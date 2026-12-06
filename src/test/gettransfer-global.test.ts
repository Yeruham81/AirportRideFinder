import { describe, expect, it, vi } from "vitest";
import { buildGlobalGetTransferQuery, validateGlobalRoute, globalGetTransferPrices, matchAirportTimeZone, type GlobalQuoteInput } from "@/providers/gettransfer/global-query";
import { productionRouteInfo } from "@/providers/gettransfer/production-client.server";
import { parseRouteInfo } from "@/providers/gettransfer/route-info";
import type { GlobalLocation } from "@/domain/global-location";
import type { CatalogAirport } from "@/search/airport-catalog";
const airport: CatalogAirport = {id:"ourairports|1",iata:"LHR",name:"Heathrow Airport",city:"London",countryCode:"gb",coords:{lat:51.47,lng:-0.45},scheduledService:true,timeZone:null,source:"ourairports",precision:"airport_reference"};
const hotel: GlobalLocation = {id:"geoapify|hotel",name:"Example Hotel",label:"Example Hotel, London",countryCode:"gb",country:"United Kingdom",city:"London",coords:{lat:51.5,lng:-0.1},timeZone:"Europe/London",kind:"hotel",precision:"point",category:"accommodation.hotel",resultType:"amenity",source:"geoapify",attribution:null};
const from = {kind:"airport" as const,place:airport}, to = {kind:"geoapify" as const,place:hotel};
const input:GlobalQuoteInput={date:"2027-01-05",time:"14:00",adults:2,children:0,infants:0,childSeats:0,boosters:0,luggage:2,skiBags:0,currency:"EUR"};
const now = new Date("2026-12-06T12:00:00Z");
describe("Global GetTransfer diagnostic",()=>{
  it("uses resolved coordinates and verified pickup zone, not client coordinates",()=>{
    expect(buildGlobalGetTransferQuery(input,from,to,"Europe/London",now)).toEqual({
      from:airport.coords,to:hotel.coords,pax:2,dateTo:"2027-01-05T14:00:00+00:00",currency:"EUR",distanceUnit:"km",
    });
    expect(buildGlobalGetTransferQuery(input,from,to,null,now)).toBeNull();
    expect(buildGlobalGetTransferQuery({...input,date:"2026-12-06",time:"15:00"},from,to,"Europe/London",now)).toBeNull();
    expect(buildGlobalGetTransferQuery({...input,children:1,childSeats:1},from,to,"Europe/London",now)).toBeNull();
    expect(buildGlobalGetTransferQuery(input,from,from,"Europe/London",now)).toBeNull();
    expect(buildGlobalGetTransferQuery(input,from,{kind:"geoapify",place:{...hotel,precision:"unknown"}},"Europe/London",now)).toBeNull();
  });
  it("reports which shared validation failed before sending supplier requests",()=>{
    expect(validateGlobalRoute(input,from,to,null,now)).toEqual({kind:"error",code:"pickup_timezone_unavailable"});
    expect(validateGlobalRoute(input,from,{kind:"geoapify",place:{...hotel,precision:"unknown"}},"Europe/London",now)).toEqual({kind:"error",code:"destination_precision_unsupported"});
    expect(validateGlobalRoute(input,from,from,"Europe/London",now)).toEqual({kind:"error",code:"same_location"});
    expect(validateGlobalRoute({...input,date:"2026-12-06"} ,from,to,"Europe/London",now)).toEqual({kind:"error",code:"pickup_date_out_of_range"});
  });
  it("allows a street or district reference while keeping unsupported broad locations rejected",()=>{
    for(const resultType of ["street","suburb","district"]){
      expect(validateGlobalRoute(input,from,{kind:"geoapify",place:{...hotel,kind:"area",precision:"area",resultType}},"Europe/London",now).kind).toBe("ok");
    }
    for(const resultType of ["country","state","county","postcode",null]){
      expect(validateGlobalRoute(input,from,{kind:"geoapify",place:{...hotel,kind:"area",precision:"area",resultType}},"Europe/London",now)).toEqual({kind:"error",code:"destination_precision_unsupported"});
    }
  });
  it("requires unambiguous airport identity before borrowing timezone",()=>{
    const matched:GlobalLocation={...hotel,name:airport.name,coords:airport.coords,kind:"airport"};
    expect(matchAirportTimeZone(airport,[matched])).toBe("Europe/London");
    expect(matchAirportTimeZone(airport,[{...matched,kind:"hotel"}])).toBeNull();
    expect(matchAirportTimeZone(airport,[matched,{...matched,id:"geoapify|other"}])).toBeNull();
    expect(matchAirportTimeZone(airport,[{...matched,countryCode:"fr"}])).toBeNull();
  });
  it("never displays indicative, unsupported or wrong-currency prices as actionable",()=>{
    const parsed=parseRouteInfo({data:{success:true,prices:{economy:{book_now:"€48"},van:{min:"€35"},business:{book_now:"US$90"},unknown:{book_now:"€20"}}}},"EUR")!;
    expect(globalGetTransferPrices(parsed,"EUR")).toEqual([{type:"economy",price:{currency:"EUR",minor:4800},actionable:false,luggageVerified:false,bookingUrl:null}]);
    expect(globalGetTransferPrices({...parsed,success:false},"EUR")).toEqual([]);
  });
  it("bounds production responses and does not expose credential echoes",async()=>{
    const query=buildGlobalGetTransferQuery(input,from,to,"Europe/London",now)!;
    const token="not-a-real-secret";
    const fake=vi.fn(async()=>new Response("x".repeat(256001)));
    expect(await productionRouteInfo(query,{token,fetchImpl:fake})).toEqual({status:"malformed_response",httpStatus:200});
    const echoed=vi.fn(async()=>Response.json({data:{success:true,prices:{economy:{min:token}}}}));
    expect(await productionRouteInfo(query,{token,fetchImpl:echoed})).toEqual({status:"malformed_response",httpStatus:200});
  });
});
