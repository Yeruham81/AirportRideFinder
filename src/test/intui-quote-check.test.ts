import { describe, expect, it, vi } from "vitest";
import { intuiQuoteCheck, INTUI_CHECK } from "@/search/intui-quote-check.server";
const TOKEN = "a".repeat(64);
const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
const KEY = "fake-intui-key";
const NOW = new Date("2026-12-04T12:00:00Z");
const env = {
  ARF_QUOTE_CHECK_TOKEN: TOKEN, ARF_CLIENT_ID_SECRET: "b".repeat(64),
  INTUI_PREVIEW_ACCESS_PASSWORD: "c".repeat(64), INTUI_PREVIEW_SESSION_SECRET: "d".repeat(64),
  INTUI_API_KEY: KEY,
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false", TRANSFERISE_PUBLIC_ENABLED: "false", ALPS2ALPS_PUBLIC_ENABLED: "false",
  INTUI_PREVIEW_ENABLED: "false", INTUI_LIVE_ENABLED: "false", GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "false",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "false", TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "false", ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "false",
};
function req(path = INTUI_CHECK, options: {host?:string;peer?:string;proto?:string;auth?:string;method?:string} = {}) {
  return Object.assign(new Request("http://" + (options.host ?? HOST) + path, {
    method: options.method ?? "POST", headers: { authorization: options.auth ?? "Bearer " + TOKEN,
      "x-forwarded-proto": options.proto ?? "https" },
  }), { runtime: { node: { req: { socket: { remoteAddress: options.peer ?? "127.0.0.1" } } } } });
}
describe("managed fixed Intui quote check", () => {
  it("denies unauthorized, off-host, nonlocal, ambiguous or non-POST requests", async () => {
    const f = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
    for (const r of [req(undefined,{auth:""}),req(undefined,{host:"example.test"}),req(undefined,{peer:"8.8.8.8"}),
      req(undefined,{proto:"http"}),req(undefined,{proto:"https, http"}),req(undefined,{method:"GET"}),
      req(INTUI_CHECK+"?date=2031-01-16"),req("/__arf-quote-check/alps-sandbox")]) {
      expect((await intuiQuoteCheck(r,env,true,f,reserve,NOW)).status).toBe(404);
    }
    expect((await intuiQuoteCheck(req(),env,false,f,reserve,NOW)).status).toBe(404);
    expect((await intuiQuoteCheck(req(),{...env,ARF_CLIENT_ID_SECRET:TOKEN},true,f,reserve,NOW)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();
  });
  it("requires all flags off, a separate key and durable quota",async()=>{
    const f=vi.fn<typeof fetch>(),reserve=vi.fn(()=>false);
    for(const patch of [{INTUI_LIVE_ENABLED:"true"},{INTUI_API_KEY:""},{INTUI_API_KEY:TOKEN}]){
      expect((await intuiQuoteCheck(req(),{...env,...patch},true,f,reserve,NOW)).status).toBe(409);
    }
    expect((await intuiQuoteCheck(req(),env,true,f,reserve,NOW)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();expect(reserve).toHaveBeenCalledTimes(1);
  });
  const row={info:{productid:"opaque-id",vehicle_type:"private",perperson:false,maxpax:"4",luggage:3,
    vehicle_class:"Standard",type_vehicle:"Sedan",intuiUrlOrderSingle:"https://example.test/private"},
    pricing:{allprice:{USD:49.5},allnettoprice:{USD:35}}};
  const body=(rows:unknown[])=>({status:"ok",response:{opaque:{travelling:rows}}});
  it("calls only GetAvailCar once and emits sanitized normalized prices",async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body([row,{...row,info:{...row.info,productid:KEY,luggage:1}}])));
    const reserve=vi.fn(()=>true);
    const res=await intuiQuoteCheck(req(),env,true,f,reserve,NOW);
    expect(res.status).toBe(200);expect(res.headers.get("cache-control")).toContain("no-store");
    const raw=await res.text();for(const s of [KEY,TOKEN,"opaque-id","example.test","allnettoprice"])expect(raw).not.toContain(s);
    expect(JSON.parse(raw)).toMatchObject({status:"ok",offerCount:1,pricesMinor:[4950],omittedCount:1,actionableOfferCount:0,trackingVerified:false});
    expect(f).toHaveBeenCalledTimes(1);expect(reserve).toHaveBeenCalledTimes(1);
    const [url,init]=f.mock.calls[0]!;
    expect(String(url)).toBe("https://api.intui.travel/ver1_0/GetAvailCar/");
    expect(init).toMatchObject({method:"POST",redirect:"manual"});
    expect(JSON.parse(String(init?.body))).toMatchObject({apikey:KEY,coordinatesType:"GEO",adults:2,
      arrivalDateTime:"2026-12-25T14:00:00",currency:"USD",multiprice:false});
    expect(env.INTUI_LIVE_ENABLED).toBe("false");
  });
  it("distinguishes unverified nonempty records from empty results",async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body([{...row,info:{...row.info,type_vehicle:"Unknown"}}])));
    const res=await intuiQuoteCheck(req(),env,true,f,()=>true,NOW);
    expect(await res.json()).toMatchObject({status:"no_verified_offers",candidateCount:1,numericPriceCount:1,
      capacityMatchCount:1,privateCapacityPriceCount:1,offerCount:0});
    const empty=await intuiQuoteCheck(req(),env,true,vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(body([]))),()=>true,NOW);
    expect(await empty.json()).toMatchObject({status:"no_offers"});
  });
  it("reports rejection and redirects without raw payload or retry",async()=>{
    for(const [r,status] of [[new Response(KEY,{status:403}),"unauthorized"],
      [new Response(null,{status:302,headers:{Location:"https://example.test"}}),"http_error"]] as const){
      const f=vi.fn<typeof fetch>().mockResolvedValueOnce(r);
      const res=await intuiQuoteCheck(req(),env,true,f,()=>true,NOW);
      const raw=await res.text();expect(raw).not.toContain(KEY);expect(raw).not.toContain("example.test");
      expect(JSON.parse(raw).status).toBe(status);expect(f).toHaveBeenCalledTimes(1);
    }
  });
});
