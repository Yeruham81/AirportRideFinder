import {describe,it,expect,vi} from "vitest";
import {lookupCoordinateTimeZone} from "@/providers/geoapify/client.server";
const point={lat:51.47,lng:-0.45};
const apiKey="mock-key-not-real-1234";
const ok={lat:point.lat,lon:point.lng,timezones:[{name:"Europe/London"}]};
describe("Exact airport coordinate time zone",()=>{
 it("uses server coordinates and header credentials with bounded quota",async()=>{
  const fetchImpl=vi.fn(async()=>Response.json(ok)),reserve=vi.fn(()=>true);
  expect(await lookupCoordinateTimeZone(point,{enabled:true,apiKey,reserve,fetchImpl})).toEqual({kind:"ok",zone:"Europe/London"});
  expect(reserve).toHaveBeenCalledTimes(1);
  const [url,init]=fetchImpl.mock.calls[0] as unknown as [string,RequestInit];
  expect(url).toBe("https://api.geoapify.com/v1/timezone?lat=51.47&lon=-0.45");
  expect(init.headers).toMatchObject({"x-api-key":apiKey});
  expect(init.redirect).toBe("manual");
 });
 it("fails closed on ambiguous, invalid or unrelated response and denied quota",async()=>{
  for(const body of [{...ok,timezones:[{name:"Europe/London"},{name:"Europe/Paris"}]},{...ok,lat:0},{...ok,timezones:[{name:"Not/AZone"}]},{...ok,timezones:[]}]){
   const result=await lookupCoordinateTimeZone(point,{enabled:true,apiKey,reserve:()=>true,fetchImpl:async()=>Response.json(body)});
   expect(result.kind).toBe("error");
  }
  const fetchImpl=vi.fn();
  expect(await lookupCoordinateTimeZone(point,{enabled:true,apiKey,reserve:()=>false,fetchImpl})).toEqual({kind:"error",code:"timezone_rate_limited"});
  expect(fetchImpl).not.toHaveBeenCalled();
 });
});
