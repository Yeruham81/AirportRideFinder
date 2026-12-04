import { describe, expect, it, vi } from "vitest";
import { alpsSandboxQuoteCheck, ALPS_SANDBOX_CHECK } from "@/search/alps-sandbox-quote-check.server";
const TOKEN = "a".repeat(64);
const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
const KEY = "fake-sandbox-key", SECRET = "fake-sandbox-secret", BEARER = "fake-provider-bearer";
const env = {
  ARF_QUOTE_CHECK_TOKEN: TOKEN, ARF_CLIENT_ID_SECRET: "b".repeat(64),
  INTUI_PREVIEW_ACCESS_PASSWORD: "c".repeat(64), INTUI_PREVIEW_SESSION_SECRET: "d".repeat(64),
  ALPS2ALPS_SANDBOX_API_KEY: KEY, ALPS2ALPS_SANDBOX_API_SECRET: SECRET,
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false", TRANSFERISE_PUBLIC_ENABLED: "false", ALPS2ALPS_PUBLIC_ENABLED: "false",
  INTUI_PREVIEW_ENABLED: "false", INTUI_LIVE_ENABLED: "false", GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "false",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "false", TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "false", ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "false",
};
function req(path = ALPS_SANDBOX_CHECK, options: {host?:string;peer?:string;proto?:string;auth?:string;method?:string} = {}) {
  return Object.assign(new Request("http://" + (options.host ?? HOST) + path, {
    method: options.method ?? "POST", headers: { authorization: options.auth ?? "Bearer " + TOKEN,
      "x-forwarded-proto": options.proto ?? "https" },
  }), { runtime: { node: { req: { socket: { remoteAddress: options.peer ?? "127.0.0.1" } } } } });
}
describe("managed fixed Alps B2B sandbox quote check", () => {
  it("rejects unauthorized or insecure requests before any supplier traffic", async () => {
    const f = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
    for (const r of [req(undefined,{auth:""}),req(undefined,{host:"example.test"}),req(undefined,{peer:"8.8.8.8"}),
      req(undefined,{proto:"http"}),req(undefined,{proto:"https, http"}),req(undefined,{method:"GET"}),
      req(ALPS_SANDBOX_CHECK+"?date=2031-01-16"),req("/__arf-quote-check/alps-public")]) {
      expect((await alpsSandboxQuoteCheck(r,env,true,f,reserve)).status).toBe(404);
    }
    expect((await alpsSandboxQuoteCheck(req(),env,false,f,reserve)).status).toBe(404);
    expect((await alpsSandboxQuoteCheck(req(),{...env,ARF_CLIENT_ID_SECRET:TOKEN},true,f,reserve)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();
  });
  it("requires all flags off, both credentials and durable quota", async () => {
    const f=vi.fn<typeof fetch>(), reserve=vi.fn(()=>false);
    expect((await alpsSandboxQuoteCheck(req(),{...env,ALPS2ALPS_SANDBOX_PREVIEW_ENABLED:"true"},true,f,reserve)).status).toBe(409);
    expect((await alpsSandboxQuoteCheck(req(),{...env,ALPS2ALPS_SANDBOX_API_SECRET:""},true,f,reserve)).status).toBe(409);
    expect((await alpsSandboxQuoteCheck(req(),env,true,f,reserve)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();expect(reserve).toHaveBeenCalledTimes(1);
  });
  it("only calls the three sandbox endpoints, creates one test transfer request and never books",async()=>{
    const f=vi.fn<typeof fetch>(async (url,init)=>{
      const path=new URL(String(url)).pathname;
      if(path.endsWith("/token"))return Response.json({token:BEARER});
      if(path.endsWith("/vehicles"))return Response.json({"2":{id:2,name:SECRET,max_passengers:3}});
      const body=JSON.parse(String(init?.body));
      const pickup=body.Transfer.outbound_date+" 14:00:00";
      return Response.json({Transfer:{id:123,TransferSelection:{outbound:{offers:{
        "requested-2":{vehicle_type_id:2,price:247,pick_up_date_time:pickup},
        "off_peak-3":{vehicle_type_id:3,price:100,pick_up_date_time:pickup},
      }}}}});
    });
    const reserve=vi.fn(()=>true);
    const res=await alpsSandboxQuoteCheck(req(),env,true,f,reserve);
    expect(res.status).toBe(200);expect(res.headers.get("cache-control")).toContain("no-store");
    const raw=await res.text();for(const secret of [KEY,SECRET,BEARER,TOKEN])expect(raw).not.toContain(secret);
    expect(JSON.parse(raw)).toMatchObject({status:"ok",offerCount:1,pricesMinor:[24700],
      omitted:0,vehicleCatalog:"available",pickupTimeMatchesCount:1,actionableOfferCount:0});
    expect(f.mock.calls.map(([u,init])=>[String(u),init?.method])).toEqual([
      ["https://sandbox.amitours.com/api/v2/token","POST"],
      ["https://sandbox.amitours.com/api/v2/vehicles","GET"],
      ["https://sandbox.amitours.com/api/v2/transfer","POST"],
    ]);
    const init=f.mock.calls[2]![1];
    expect(JSON.parse(String(init?.body)).Transfer).toMatchObject({route_from_code:"airport-1",route_to_code:"resort-11",adult_count:2,is_return:0});
    expect(f.mock.calls.every(([,i])=>i?.redirect==="manual")).toBe(true);
    expect(env.ALPS2ALPS_SANDBOX_PREVIEW_ENABLED).toBe("false");
    expect(reserve).toHaveBeenCalledTimes(1);
  });
  it("reports failed authentication without retrying or leaking credentials",async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(SECRET,{status:401}));
    const res=await alpsSandboxQuoteCheck(req(),env,true,f,()=>true);
    const raw=await res.text();expect(raw).not.toContain(SECRET);
    expect(JSON.parse(raw)).toMatchObject({status:"unauthorized",stage:"token"});
    expect(f).toHaveBeenCalledTimes(1);
  });
});
