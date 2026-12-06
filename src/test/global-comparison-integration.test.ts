import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {webcrypto} from "node:crypto";
import type {GlobalLocation} from "@/domain/global-location";
import type {CatalogAirport} from "@/search/airport-catalog";
import type {GlobalComparisonInput} from "@/search/global-comparison.types";
const mock=vi.hoisted(()=>({resolve:vi.fn(),zone:vi.fn()}));
vi.mock("@/search/global-record.server",()=>({resolveGlobalRecord:mock.resolve}));
vi.mock("@/providers/geoapify/client.server",()=>({lookupManagedCoordinateTimeZone:mock.zone}));
import {fetchGlobalComparison} from "@/search/global-comparison.server";
const airport:CatalogAirport={id:"ourairports|1",iata:"CDG",name:"Test airport",city:"Paris",countryCode:"fr",coords:{lat:49.01,lng:2.55},scheduledService:true,timeZone:null,source:"ourairports",precision:"airport_reference"};
const hotel:GlobalLocation={id:"geoapify|hotel",name:"Test hotel",label:"Test hotel, Paris",countryCode:"fr",country:"France",city:"Paris",coords:{lat:48.86,lng:2.33},timeZone:"Europe/Paris",kind:"hotel",precision:"point",category:"accommodation.hotel",resultType:"amenity",source:"geoapify",attribution:null};
const input:GlobalComparisonInput={from:{id:airport.id,query:"CDG",mode:"autocomplete"},to:{id:hotel.id,query:"Test hotel",mode:"autocomplete"},date:"2026-12-25",time:"14:00",pickupTimeZone:"Europe/Paris",adults:2,children:0,infants:0,childSeats:0,boosters:0,luggage:2,skiBags:0,currency:"USD"};
const allowed={intui:true,gettransfer:true};
const row=(id:string,price:number,bags=3)=>({info:{productid:id,vehicle_type:"private",perperson:false,maxpax:4,luggage:bags,vehicle_class:"Standard",type_vehicle:"Sedan",IntuiUrlOrderSingle:"https://en.intui.travel/transfer/"+id+"/"},pricing:{allprice:{USD:price}}});
const route=(rows:unknown[],iata="CDG")=>({LocationInfo:{StationType:"AIR",StationCode:iata},travelling:rows});
const ok=(response:unknown)=>({status:"ok",response});
let intuiBody:unknown,gtStatus:number,convert:boolean;
const network=vi.fn(async(url:RequestInfo|URL,init?:RequestInit)=>{
  const address=String(url);
  if(address==="https://api.intui.travel/ver1_0/GetAvailCar/")return new Response(JSON.stringify(intuiBody));
  if(address.startsWith("https://gettransfer.com/api/route_info?"))return new Response(JSON.stringify({data:{success:true,prices:{economy:{min:"US$50"},van:{min:"US$55"}}}}),{status:gtStatus});
  if(address==="https://api.travelpayouts.com/links/v1/create"){
    const payload=JSON.parse(String(init?.body));
    if(!convert)return new Response("{}",{status:503});
    return new Response(JSON.stringify({code:"success",result:{trs:612294,marker:123,links:payload.links.map((l:{url:string},i:number)=>({url:l.url,code:"success",partner_url:"https://intui.tpk.lv/test-"+i}))}}));
  }
  throw Error("Unexpected mock network call");
});
const calls=(host:string)=>network.mock.calls.filter(([url])=>String(url).startsWith(host));
beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubGlobal("crypto",webcrypto);vi.stubGlobal("fetch",network);
  vi.useFakeTimers();vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
  vi.stubEnv("INTUI_LIVE_ENABLED","true");vi.stubEnv("INTUI_API_KEY","fake-intui-secret-only");
  vi.stubEnv("TRAVELPAYOUTS_API_TOKEN","fake-tp-secret-only");vi.stubEnv("TRAVELPAYOUTS_MARKER","123");
  vi.stubEnv("GETTRANSFER_PRODUCTION_TOKEN","fake-gt-secret-only");
  mock.resolve.mockImplementation(async(p:{id:string})=>p.id===airport.id?{kind:"airport",place:airport}:p.id===hotel.id?{kind:"geoapify",place:hotel}:{kind:"error"});
  mock.zone.mockResolvedValue({kind:"ok",zone:"Europe/Paris"});
  intuiBody=ok({metadata:{LocationInfo:{},extra:true},route:route([row("valid",76),row("too-small",20,1)])});
  gtStatus=200;convert=true;
});
afterEach(()=>{vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals();});
describe("Global comparison with real parsers and mocked upstream HTTP",()=>{
  it("returns only capacity-qualified converted Intui quotes and independent GetTransfer From prices",async()=>{
    const result=await fetchGlobalComparison(input,allowed);
    expect(result.intui).toMatchObject({status:"ok",offers:[{price:{minor:7600,currency:"USD"},maxPassengers:4,maxLuggage:3,bookingUrl:"https://intui.tpk.lv/test-0"}]});
    expect(result.intui.offers).toHaveLength(1);
    expect(result.gettransfer).toMatchObject({status:"ok",offers:[{price:{minor:5000},priceSource:"min"},{price:{minor:5500},priceSource:"min"}]});
    expect(network).toHaveBeenCalledTimes(3);
    const [url,init]=calls("https://api.intui.travel")[0]!;
    expect(String(url)).not.toContain("fake");
    expect(JSON.parse(String(init?.body))).toMatchObject({coordinatesType:"GEO",gpsLatR:airport.coords.lat,gpsLngEnd:hotel.coords.lng,adults:2,arrivalDateTime:"2026-12-25T14:00:00",apikey:"fake-intui-secret-only"});
    const tp=JSON.parse(String(calls("https://api.travelpayouts.com")[0]?.[1]?.body));
    expect(tp).toEqual({trs:612294,marker:123,shorten:true,links:[{url:"https://en.intui.travel/transfer/valid/",sub_id:"arf_search"}]});
    expect(JSON.stringify(result)).not.toMatch(/fake-|en\.intui\.travel|LocationInfo|travelling/);
  });
  it("blocks Geneva empty and Paris multiple-group responses without converting links or losing GetTransfer",async()=>{
    const fixtures=[
      {body:ok({a:{LocationInfo:{}},b:{LocationInfo:{}},c:{LocationInfo:{}}}),status:"no_offers"},
      {body:ok({a:route([])}),status:"no_offers"},
      {body:ok({a:route(Array.from({length:4},(_,i)=>row("a"+i,90))),b:route(Array.from({length:4},(_,i)=>row("b"+i,80))),c:route(Array.from({length:48},(_,i)=>row("c"+i,70)))}),status:"error"},
      {body:ok({a:route([row("correct",50)]),b:route([row("wrong",25)],"ORY")}),status:"error"},
      {body:ok({a:route([row("wrong",25)],"ORY")}),status:"error"},
    ];
    for(const fixture of fixtures){
      network.mockClear();intuiBody=fixture.body;
      const result=await fetchGlobalComparison(input,allowed);
      expect(result.intui).toEqual({status:fixture.status,offers:[]});
      expect(result.gettransfer.offers).toHaveLength(2);
      expect(calls("https://api.travelpayouts.com")).toHaveLength(0);
      expect(network).toHaveBeenCalledTimes(2);
    }
  });
  it("keeps each provider independent when conversion or GetTransfer fails",async()=>{
    convert=false;
    const noLink=await fetchGlobalComparison(input,allowed);
    expect(noLink.intui).toEqual({status:"error",offers:[]});
    expect(noLink.gettransfer.offers).toHaveLength(2);
    network.mockClear();convert=true;gtStatus=429;
    const limited=await fetchGlobalComparison(input,allowed);
    expect(limited.gettransfer).toEqual({status:"rate_limited",offers:[]});
    expect(limited.intui.offers).toHaveLength(1);
    expect(calls("https://gettransfer.com")).toHaveLength(1);
  });
  it("revalidates missing geocoder pickup timezone using exact server coordinates",async()=>{
    mock.resolve.mockImplementation(async(p:{id:string})=>p.id===airport.id?{kind:"airport",place:airport}:p.id===hotel.id?{kind:"geoapify",place:{...hotel,timeZone:null}}:{kind:"error"});
    const reversed={...input,from:input.to,to:input.from};
    const result=await fetchGlobalComparison(reversed,allowed);
    expect(mock.zone).toHaveBeenCalledWith(hotel.coords);
    expect(result.gettransfer.status).toBe("ok");
    network.mockClear();mock.zone.mockResolvedValue({kind:"error",code:"timezone_unavailable"});
    expect(await fetchGlobalComparison(reversed,allowed)).toEqual({intui:{status:"error",offers:[]},gettransfer:{status:"error",offers:[]}});
    expect(network).not.toHaveBeenCalled();
  });
  it("does not contact suppliers for invalid route, timezone, or disabled search",async()=>{
    for(const request of [{...input,pickupTimeZone:"Europe/London"},{...input,to:input.from},{...input,childSeats:1},{...input,date:"2026-12-01"}]){
      expect((await fetchGlobalComparison(request,allowed)).intui.offers).toEqual([]);
    }
    expect(await fetchGlobalComparison(input,{intui:false,gettransfer:false})).toEqual({intui:{status:"disabled",offers:[]},gettransfer:{status:"disabled",offers:[]}});
    expect(network).not.toHaveBeenCalled();
    expect((await fetchGlobalComparison({...input,currency:"GBP"},{intui:true,gettransfer:false})).intui.status).toBe("unsupported");
    expect(network).not.toHaveBeenCalled();
  });
});
