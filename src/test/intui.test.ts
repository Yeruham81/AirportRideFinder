import { describe, expect, it, vi } from "vitest";
import { LOCATIONS } from "@/data/locations";
import type { TransferSearchRequest } from "@/domain/types";
import { getAdapters } from "@/providers/registry";
import { createIntuiAdapter } from "@/providers/intui/adapter.server";
import { fetchIntuiGetAvailCar, INTUI_GET_AVAIL_CAR_URL } from "@/providers/intui/client.server";
import { buildIntuiGeoRequest,buildIntuiIgWireRequest } from "@/providers/intui/request";
import { parseIntuiResponse, summarizeIntuiResponseShape, selectIntuiAirportGroup, inspectIntuiComparisonEnvelope } from "@/providers/intui/response";

const pickup = LOCATIONS.find((l) => l.id === "lhr")!;
const dropoff = LOCATIONS.find((l) => l.id === "central-london")!;
const transfer: TransferSearchRequest = {
  pickupId: "lhr",
  dropoffId: "central-london",
  localDate: "2026-12-15",
  localTime: "10:05",
  timeZone: "Europe/London",
  passengers: 2,
  luggage: 2,
  preferredCurrency: null,
};
const query = buildIntuiGeoRequest(transfer, pickup, dropoff);
const liveEnv = { INTUI_API_KEY: "test-placeholder-only", INTUI_LIVE_ENABLED: "true" };
const mockJson = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers }));

describe("Intui GEO request (pure, never makes network calls)", () => {
  it("builds documented one-way coordinate request for London in USD", () => {
    expect(query).toEqual({
      coordinatesType: "GEO",
      gpsLatR: pickup.coords!.lat, gpsLngR: pickup.coords!.lng,
      gpsLatEnd: dropoff.coords!.lat, gpsLngEnd: dropoff.coords!.lng,
      adults: 2, arrivalDateTime: "2026-12-15T10:05:00",
      currency: "USD", lang: "en", multiprice: false,
    });
    expect(JSON.stringify(query)).not.toMatch(/apikey|api_key|token|secret/i);
  });
  it("builds IG with the airport code and destination coordinates only",()=>{
    expect(buildIntuiIgWireRequest(query,"LHR")).toEqual({coordinatesType:"IG",iata:"LHR",
      gpsLatR:query.gpsLatEnd,gpsLngR:query.gpsLngEnd,bookingType:2,adults:2,
      arrivalDateTime:query.arrivalDateTime,currency:"USD",lang:"en",multiprice:false});
    expect(buildIntuiIgWireRequest(query,undefined)).toBeNull();
    expect(buildIntuiIgWireRequest(query,"London")).toBeNull();
  });
  it("rejects invalid pickup times, locations, and unsupported currencies", () => {
    expect(() => buildIntuiGeoRequest({ ...transfer, localTime: "10:07" }, pickup, dropoff)).toThrow("invalid_pickup_datetime");
    expect(() => buildIntuiGeoRequest({ ...transfer, timeZone: "UTC" }, pickup, dropoff)).toThrow("pickup_zone_mismatch");
    expect(() => buildIntuiGeoRequest(transfer, pickup, pickup)).toThrow("invalid_locations");
    expect(() => buildIntuiGeoRequest({ ...transfer, preferredCurrency: "JPY" }, pickup, dropoff)).toThrow("unsupported_currency");
  });
});

describe("Intui response parser (fail closed until price contract verified)", () => {
  it("identifies empty successful responses without inventing prices", () => {
    expect(parseIntuiResponse({ status: "ok", LocationInfo: { travelling: [] } }, query)).toEqual({
      status: "no_offers", offers: [], diagnostics: [],
    });
  });
  it("does not expose unverified prices or booking links", () => {
    const parsed = parseIntuiResponse({
      status: "ok",
      LocationInfo: { travelling: [{
        info: { productid: 1234, vehicle_type: "private", type_vehicle: "Sedan",
          vehicle_class: "Standard", maxpax: 4, luggage: 2, free_cancellation: 24,
          intuiUrlOrderSingle: "https://www.intui.travel/secret-booking" },
        additional: { meet_greet: 1 },
        pricing: { allprice: { unknown: "99" } },
      }] },
    }, query);
    expect(parsed.status).toBe("unverified_price_contract");
    if (parsed.status !== "unverified_price_contract") throw new Error("expected fail closed");
    expect(parsed.offers).toHaveLength(0);
    expect(parsed.omittedCount).toBe(1);
    expect(parsed.diagnostics).toHaveLength(1);
    expect(parsed.diagnostics[0]).toMatchObject({
      maxPassengers: 4, maxLuggage: 2, cancellation: { kind: "free_until", hoursBefore: 24 },
      meetAndGreet: true, priceStatus: "unverified_contract", trackingEnabled: false,
    });
    expect(JSON.stringify(parsed)).not.toContain("secret-booking");
  });

  it("recognizes observed nested response envelope and string-number capacities", () => {
    const body = {
      status: "ok",
      response: {
        route_123: {
          LocationInfo: { distance: 27 },
          travelling: [
            {
              info: {
                vehicle_type: "private",
                maxpax: "4", luggage: 2,
                free_cancellation: "24", type_vehicle: "Sedan",
                vehicle_class: "Standard",
              },
              additional: { meet_greet: 1 },
              pricing: { allprice: { USD: 69.5 }, allnettoprice: { USD: 50 } },
            },
            {
              info: { maxpax: "2", luggage: 1, free_cancellation: "0" },
              pricing: { allprice: { EUR: 10 } },
            },
          ],
        },
      },
    };
    const parsed = parseIntuiResponse(body, query);
    expect(parsed.status).toBe("unverified_price_contract");
    if (parsed.status !== "unverified_price_contract") throw new Error("expected fail closed");
    expect(parsed.omittedCount).toBe(2);
    expect(parsed.offers).toEqual([]);
    expect(parsed.diagnostics).toHaveLength(2);
    expect(parsed.diagnostics[0]).toMatchObject({
      maxPassengers: 4, maxLuggage: 2,
      cancellation: { kind: "free_until", hoursBefore: 24 },
      requestedCurrencyPriceType: "number",
      trackingEnabled: false,
    });
    expect(parsed.diagnostics[1]).toMatchObject({
      maxPassengers: 2, maxLuggage: 1,
      cancellation: { kind: "unknown" },
      requestedCurrencyPriceType: "missing_or_invalid",
    });
    expect(JSON.stringify(parsed)).not.toContain("route_123");
    expect(JSON.stringify(parsed)).not.toContain("allnettoprice");
    expect(JSON.stringify(parsed)).not.toContain("69.5");
  });

  it("accepts the documented GEO envelope with one travelling group and a metadata-only group",()=>{
    const fixture={status:"ok",response:{
      route_a:{LocationInfo:{ResortName:"Other service area"}},
      route_b:{LocationInfo:{ResortName:"Quoted service area"},travelling:[{info:{maxpax:4,luggage:2},pricing:{allprice:{USD:33}}}]},
    }};
    const result=parseIntuiResponse(fixture,query);
    expect(result.status).toBe("unverified_price_contract");
    if(result.status==="unverified_price_contract")expect(result.diagnostics).toHaveLength(1);
    expect(parseIntuiResponse({status:"ok",response:{a:{LocationInfo:{},travelling:[]},b:{LocationInfo:{},travelling:[]}}},query).status).toBe("malformed_response");
    expect(parseIntuiResponse({status:"ok",response:{a:{LocationInfo:{},travelling:[]},b:{LocationInfo:{},unexpected:true}}},query).status).toBe("no_offers");
  });
  it("accepts the observed Bangkok shape with 24 rows and two metadata siblings, without reading unknown fields",()=>{
    const entries=Array.from({length:24},()=>({info:{maxpax:4,luggage:2},pricing:{allprice:{USD:33}}}));
    const fixture={status:"ok",response:{
      route_a:{LocationInfo:{},extra:{pricing:{allprice:{USD:1}}}},
      route_b:{LocationInfo:{},extra:"ignored"},
      route_c:{LocationInfo:{},extra:{travelling:[{info:{maxpax:4,luggage:2}}]},travelling:entries},
    }};
    const result=parseIntuiResponse(fixture,query);
    expect(result.status).toBe("unverified_price_contract");
    if(result.status==="unverified_price_contract"){
      expect(result.omittedCount).toBe(24);
      expect(result.diagnostics).toHaveLength(24);
    }
    for(const invalid of [
      {LocationInfo:{},travelling:[]},
      {LocationInfo:{},travelling:{"0":{}}},
      {LocationInfo:{travelling:[]},extra:true},
      {extra:true},
      null,
    ]){
      expect(parseIntuiResponse({status:"ok",response:{...fixture.response,invalid}},query).status).toBe("malformed_response");
    }
    expect(parseIntuiResponse({status:"ok",response:{a:{LocationInfo:{},extra:true},b:{LocationInfo:{},extra:false}}},query).status).toBe("malformed_response");
  });
  it("classifies the observed location-only GEO response as no returned quotes",()=>{
    const fixture={status:"ok",response:{
      a:{LocationInfo:{ResortId:101}},
      b:{LocationInfo:{ResortId:102}},
      c:{LocationInfo:{ResortId:103}},
    }};
    expect(parseIntuiResponse(fixture,query)).toEqual({status:"no_offers",offers:[],diagnostics:[]});
    for(const invalid of [
      {status:"ok",response:{}},
      {status:"ok",response:{a:{LocationInfo:null}}},
      {status:"ok",response:{a:{LocationInfo:{},returning:[]}}},
      {status:"ok",response:{a:{LocationInfo:{travelling:[]}}}},
      {status:"ok",response:{a:{LocationInfo:{},extra:true}}},
      {status:"ok",response:{a:{LocationInfo:{},travelling:null}}},
    ])expect(parseIntuiResponse(invalid,query).status).toBe("malformed_response");
  });
  it("summarizes response group types without exposing raw field names or values",()=>{
    const fixture={status:"ok",response:{"private-route-id":{LocationInfo:{name:"private-address"},travelling:{"0":{info:{secret:"private-value"}}},"private-extra":true},other:null}};
    const shape=summarizeIntuiResponseShape(fixture);
    expect(shape).toMatchObject({rootType:"object",responseType:"object",groupCount:2,groups:[
      {type:"object",fieldCount:3,locationInfoType:"object",travellingType:"object",travellingCount:1,travellingIndexedObject:true,otherFieldCount:1},
      {type:"null",travellingType:"missing"}
    ]});
    expect(JSON.stringify(shape)).not.toContain("private-");
    expect(summarizeIntuiResponseShape({response:Object.fromEntries(Array.from({length:30},(_,i)=>[String(i),null]))}).groups).toHaveLength(20);
  });
  it("selects the sole explicitly matching airport, never the largest priced group",()=>{
    const rows=(n:number)=>Array.from({length:n},()=>({info:{maxpax:4,luggage:2}}));
    const first={LocationInfo:{StationType:"AIR",StationCode:"ORY"},travelling:rows(4)};
    const second={LocationInfo:{StationType:"AIR",StationCode:"CDG"},travelling:rows(4)};
    const third={LocationInfo:{StationType:"AIR",StationCode:"BVA"},travelling:rows(48)};
    const fixture={status:"ok",response:{a:first,b:second,c:third}};
    const selected=selectIntuiAirportGroup(fixture,"CDG");
    expect(selected.selection).toEqual({selectedGroup:2,totalGroups:3,rawRowCount:4});
    const parsed=parseIntuiResponse(selected.body,query);
    expect(parsed.status).toBe("unverified_price_contract");
    if(parsed.status==="unverified_price_contract")expect(parsed.omittedCount).toBe(4);
    for(const changed of [
      {...third,LocationInfo:{StationType:"AIR",StationCode:"CDG"}},
      {...third,LocationInfo:{StationType:"AIR"}},
      {...third,LocationInfo:{StationType:"unknown",StationCode:"BVA"}},
      {...third,travelling:null},
      {...third,LocationInfo:{StationType:"AIR",StationCode:"BVA",travelling:[]}},
    ]){
      const ambiguous={status:"ok",response:{a:first,b:second,c:changed}};
      expect(selectIntuiAirportGroup(ambiguous,"CDG").body).toBe(ambiguous);
      expect(parseIntuiResponse(ambiguous,query).status).toBe("malformed_response");
    }
    expect(selectIntuiAirportGroup(fixture,undefined).body).toBe(fixture);
    expect(selectIntuiAirportGroup(fixture,"LHR").body).toBe(fixture);
    expect(summarizeIntuiResponseShape(fixture,"CDG",query).groups.map(g=>g.airportMatch)).toEqual(["different_airport","match","different_airport"]);
  });
  it("rejects ambiguous response groups without selecting the wrong route", () => {
    const body = {
      status: "ok",
      response: {
        first: { travelling: [] },
        second: { travelling: [] },
      },
    };
    expect(parseIntuiResponse(body, query).status).toBe("malformed_response");
  });

  it("rejects unknown and authorization-error payloads", () => {
    expect(parseIntuiResponse({ status: "authorization_error" }, query).status).toBe("authorization_error");
    expect(parseIntuiResponse({ status: "wrong_params" }, query).status).toBe("wrong_params");
    expect(parseIntuiResponse({ status: "ok" }, query).status).toBe("malformed_response");
  });
});

describe("Intui server transport (all calls mocked)", () => {
  it("never contacts provider when disabled or missing the secret", async () => {
    const fetchImpl = vi.fn();
    expect(await fetchIntuiGetAvailCar(query, { env: { INTUI_LIVE_ENABLED: "false", INTUI_API_KEY: "x" }, fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual({ status: "disabled" });
    expect(await fetchIntuiGetAvailCar(query, { env: { INTUI_LIVE_ENABLED: "true" }, fetchImpl: fetchImpl as unknown as typeof fetch })).toEqual({ status: "missing_secret" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("uses POST JSON over HTTPS with key only in body, never in URL", async () => {
    const f = mockJson(200, { status: "ok", LocationInfo: { travelling: [] } });
    const result = await fetchIntuiGetAvailCar(query, { env: liveEnv, fetchImpl: f });
    expect(result.status).toBe("no_offers");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(INTUI_GET_AVAIL_CAR_URL);
    expect(url.startsWith("https://")).toBe(true);
    expect(url).not.toContain(liveEnv.INTUI_API_KEY);
    expect(init.method).toBe("POST");
    expect(init.redirect).toBe("manual");
    expect(JSON.parse(init.body as string)).toMatchObject({ ...query, apikey: liveEnv.INTUI_API_KEY });
    expect(JSON.stringify(result)).not.toContain(liveEnv.INTUI_API_KEY);
  });
  it("does not automatically follow redirects or forward the API key to a new host", async () => {
    const mock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(null, {
        status: 302,
        headers: { Location: "https://other.example/collect" },
      })
    );
    const result = await fetchIntuiGetAvailCar(query, {
      env: liveEnv,
      fetchImpl: mock as unknown as typeof fetch,
    });
    expect(result).toEqual({ status: "http_error", httpStatus: 302 });
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock.mock.calls[0]?.[1]?.redirect).toBe("manual");
    expect(JSON.stringify(result)).not.toContain("other.example");
    expect(JSON.stringify(result)).not.toContain(liveEnv.INTUI_API_KEY);
  });

  it("handles HTTP and provider authorization failures and rate limits", async () => {
    expect((await fetchIntuiGetAvailCar(query, { env: liveEnv, fetchImpl: mockJson(403, {}) })).status).toBe("unauthorized");
    expect((await fetchIntuiGetAvailCar(query, { env: liveEnv, fetchImpl: mockJson(200, { status: "authorization_error" }) })).status).toBe("unauthorized");
    expect(await fetchIntuiGetAvailCar(query, { env: liveEnv, fetchImpl: mockJson(429, {}, { "retry-after": "30" }) })).toEqual({
      status: "rate_limited", retryAfterSeconds: 30,
    });
  });
  it("returns sanitized errors for malformed bodies and network failures", async () => {
    const badJson = vi.fn(async () => new Response("not JSON", { status: 200 }));
    expect((await fetchIntuiGetAvailCar(query, { env: liveEnv, fetchImpl: badJson })).status).toBe("malformed_response");
    const broken = vi.fn(async () => { throw new Error("private networking details"); });
    expect(await fetchIntuiGetAvailCar(query, { env: liveEnv, fetchImpl: broken })).toEqual({ status: "network_error" });
  });
  it("distinguishes malformed JSON, oversized bodies and ambiguous priced groups without exposing payloads",async()=>{
    const check=async(body:string,headers:Record<string,string>={})=>fetchIntuiGetAvailCar(query,{env:liveEnv,fetchImpl:async()=>new Response(body,{headers})});
    expect(await check("not JSON")).toEqual({status:"malformed_response",reason:"invalid_json"});
    expect(await check("x".repeat(1_000_001))).toEqual({status:"malformed_response",reason:"response_too_large"});
    expect(await check("{}",{"content-length":"1000001"})).toEqual({status:"malformed_response",reason:"response_too_large"});
    expect(await check(JSON.stringify({status:"ok",response:{a:{travelling:[]},b:{travelling:[]}}}))).toEqual({status:"malformed_response",reason:"ambiguous_travelling_groups"});
    expect((await check(JSON.stringify({status:"ok",response:{a:{LocationInfo:{}}}}))).status).toBe("no_offers");
    expect(await check(JSON.stringify({status:"ok",response:{a:{LocationInfo:{},extra:true}}}))).toEqual({status:"malformed_response",reason:"missing_travelling"});
    expect(await check(JSON.stringify({status:"secret-provider-message"}))).toEqual({status:"malformed_response",reason:"unexpected_provider_status"});
  });
  it("returns only sanitized shape details when explicitly requested by private diagnostic",async()=>{
    const fixture={status:"ok",response:{secretRoute:{LocationInfo:{address:"private-address"},travelling:{"0":{}}}}};
    const result=await fetchIntuiGetAvailCar(query,{env:liveEnv,fetchImpl:mockJson(200,fixture),includeResponseShape:true});
    expect(result).toMatchObject({status:"malformed_response",reason:"invalid_response_group",responseShape:{groups:[{travellingType:"object",travellingIndexedObject:true}]}});
    expect(JSON.stringify(result)).not.toContain("secretRoute");
    expect(JSON.stringify(result)).not.toContain("private-address");
    expect(await fetchIntuiGetAvailCar(query,{env:liveEnv,fetchImpl:mockJson(200,fixture)})).toEqual({status:"malformed_response",reason:"invalid_response_group"});
  });
  it("uses the same selected airport group for normalization and booking candidates",async()=>{
    const makeRow=(id:string,price:number)=>({info:{productid:id,vehicle_type:"private",perperson:false,maxpax:4,luggage:3,vehicle_class:"Standard",type_vehicle:"Sedan",IntuiUrlOrderSingle:"https://en.intui.travel/transfer/"+id+"/"},pricing:{allprice:{USD:price}}});
    const fixture={status:"ok",response:{
      other:{LocationInfo:{StationType:"AIR",StationCode:"ORY"},travelling:[makeRow("other",1)]},
      selected:{LocationInfo:{StationType:"AIR",StationCode:"CDG"},travelling:[{...makeRow("omitted",2),info:{...makeRow("omitted",2).info,luggage:0}},makeRow("wanted",45)]},
    }};
    const observer=vi.fn();
    const result=await fetchIntuiGetAvailCar(query,{env:liveEnv,fetchImpl:mockJson(200,fixture),expectedAirportIata:"CDG",normalization:{searchRef:"route",retrievedAt:"2026-12-06T00:00:00Z",passengers:2,luggage:2},onBookingCandidates:observer});
    expect(result).toMatchObject({status:"ok",airportGroupSelection:{selectedGroup:2,totalGroups:2,rawRowCount:2},offers:[{id:"intui:route:1",providerOfferId:"wanted",price:{quotedPrice:{minor:4500}}}]});
    expect(observer).toHaveBeenCalledTimes(1);
    expect(observer.mock.calls[0]?.[0]).toMatchObject([{orderUrl:"https://en.intui.travel/transfer/wanted/"}]);
    expect(JSON.stringify(result)).not.toContain("https://");
    const unknown=await fetchIntuiGetAvailCar(query,{env:liveEnv,fetchImpl:mockJson(200,fixture),expectedAirportIata:"LHR",includeResponseShape:true});
    expect(unknown).toMatchObject({status:"malformed_response",reason:"ambiguous_travelling_groups",responseShape:{groups:[{airportMatch:"different_airport"},{airportMatch:"different_airport"}]}});
  });
  it("runs one explicit IG request, validates airport identity, and keeps GEO unchanged",async()=>{
    const row={info:{productid:"test-ig",vehicle_type:"private",perperson:false,maxpax:4,luggage:3,vehicle_class:"Standard",type_vehicle:"Sedan",IntuiUrlOrderSingle:"https://en.intui.travel/transfer/test-ig/"},pricing:{allprice:{USD:45}}};
    const fixture={status:"ok",response:{route:{LocationInfo:{StationType:"AIR",StationCode:"LHR"},travelling:[row]}}};
    const fetchImpl=mockJson(200,fixture);
    const observer=vi.fn();
    const options={env:liveEnv,fetchImpl,requestMode:"IG" as const,expectedAirportIata:"LHR",normalization:{searchRef:"ig",retrievedAt:"2026-12-06T00:00:00Z",passengers:2,luggage:2},onBookingCandidates:observer};
    const result=await fetchIntuiGetAvailCar(query,options);
    expect(result).toMatchObject({status:"ok",offers:[{providerOfferId:"test-ig",price:{quotedPrice:{minor:4500}}}]});
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url,init]=fetchImpl.mock.calls[0] as unknown as [string,RequestInit];
    expect(url).toBe(INTUI_GET_AVAIL_CAR_URL);
    expect(JSON.parse(String(init.body))).toEqual({...buildIntuiIgWireRequest(query,"LHR"),apikey:liveEnv.INTUI_API_KEY});
    expect(observer.mock.calls[0]?.[0]).toMatchObject([{orderUrl:"https://en.intui.travel/transfer/test-ig/"}]);
    expect(JSON.stringify(result)).not.toContain("https://");
    for(const location of [{StationType:"AIR",StationCode:"CDG"},{StationType:"AIR"},{}]){
      const wrong={status:"ok",response:{route:{LocationInfo:location,travelling:[row]}}};
      expect(await fetchIntuiGetAvailCar(query,{...options,fetchImpl:mockJson(200,wrong)})).toMatchObject({status:"malformed_response",reason:"airport_identity_unverified"});
    }
    const ambiguous={status:"ok",response:{...fixture.response,another:fixture.response.route}};
    expect(await fetchIntuiGetAvailCar(query,{...options,fetchImpl:mockJson(200,ambiguous)})).toMatchObject({status:"malformed_response",reason:"ambiguous_travelling_groups"});
    const unused=vi.fn();
    const invalid=await fetchIntuiGetAvailCar(query,{env:liveEnv,requestMode:"IG",fetchImpl:unused});
    expect(invalid).toEqual({status:"wrong_params"});
    expect(unused).not.toHaveBeenCalled();
    expect((await fetchIntuiGetAvailCar(query,{env:liveEnv,fetchImpl:mockJson(200,{status:"ok",LocationInfo:{travelling:[]}})})).status).toBe("no_offers");
  });
  it("strict comparison rejects even disambiguatable multi-array responses before link conversion",async()=>{
    const row={info:{productid:"strict",vehicle_type:"private",perperson:false,maxpax:4,luggage:3,vehicle_class:"Standard",type_vehicle:"Sedan",IntuiUrlOrderSingle:"https://en.intui.travel/transfer/strict/"},pricing:{allprice:{USD:45}}};
    const route={LocationInfo:{StationType:"AIR",StationCode:"LHR"},travelling:[row]};
    const fixture={status:"ok",response:{a:route,b:{...route,LocationInfo:{StationType:"AIR",StationCode:"CDG"}}}};
    const observer=vi.fn();
    const options={env:liveEnv,strictComparison:true,expectedAirportIata:"LHR",normalization:{searchRef:"strict",retrievedAt:"2026-12-06T00:00:00Z",passengers:2,luggage:2},onBookingCandidates:observer};
    expect(await fetchIntuiGetAvailCar(query,{...options,fetchImpl:mockJson(200,fixture)})).toEqual({status:"malformed_response",reason:"ambiguous_travelling_groups"});
    expect(observer).not.toHaveBeenCalled();
    const single={status:"ok",response:{metadata:{LocationInfo:{},extra:true},route}};
    expect(await fetchIntuiGetAvailCar(query,{...options,fetchImpl:mockJson(200,single)})).toMatchObject({status:"ok",offers:[{providerOfferId:"strict"}]});
    expect(observer).toHaveBeenCalledTimes(1);
    const zero={status:"ok",response:{a:{LocationInfo:{}},b:{LocationInfo:{}}}};
    expect(await fetchIntuiGetAvailCar(query,{...options,fetchImpl:mockJson(200,zero)})).toMatchObject({status:"no_offers"});
    expect(observer).toHaveBeenCalledTimes(1);
    expect(inspectIntuiComparisonEnvelope({status:"ok",response:{route:{...route,LocationInfo:{StationType:"AIR",StationCode:"CDG"}}}},"LHR")).toEqual({kind:"error",reason:"airport_identity_unverified"});
    expect(inspectIntuiComparisonEnvelope({status:"ok",LocationInfo:{travelling:[row]}},"LHR")).toEqual({kind:"error",reason:"invalid_response_root"});
  });
  it("does not register Intui in the four-provider demonstration", async () => {
    expect(getAdapters()).toHaveLength(4);
    expect(getAdapters().some((a) => a.provider.id === "intui")).toBe(false);
    const a = createIntuiAdapter(LOCATIONS);
    const r = await a.search(transfer, { searchRef: "test" });
    expect(r.status).toBe("error");
    expect(r.offers).toEqual([]);
  });
});
