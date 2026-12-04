import { describe, expect, it, vi } from "vitest";
import { transferiseQuoteCheck, TRANSFERISE_SANDBOX_CHECK, TRANSFERISE_PRODUCTION_CHECK } from "@/search/transferise-quote-check.server";
const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
const TOKEN = "a".repeat(64);
const SANDBOX = "tfx_test_fixture_secret";
const PRODUCTION = "tfx_fixture_secret";
const NOW = new Date("2026-12-04T12:00:00Z");
const env = {
  ARF_QUOTE_CHECK_TOKEN: TOKEN, ARF_CLIENT_ID_SECRET: "b".repeat(64),
  INTUI_PREVIEW_ACCESS_PASSWORD: "c".repeat(64), INTUI_PREVIEW_SESSION_SECRET: "d".repeat(64),
  TRANSFERISE_SANDBOX_API_KEY: SANDBOX, TRANSFERISE_PRODUCTION_API_KEY: PRODUCTION,
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false", TRANSFERISE_PUBLIC_ENABLED: "false", ALPS2ALPS_PUBLIC_ENABLED: "false",
  INTUI_PREVIEW_ENABLED: "false", INTUI_LIVE_ENABLED: "false", GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "false",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "false", TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "false", ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "false",
};
function req(path = TRANSFERISE_SANDBOX_CHECK, options: {host?:string;peer?:string;proto?:string;auth?:string;method?:string} = {}) {
  return Object.assign(new Request("http://" + (options.host ?? HOST) + path, {
    method: options.method ?? "POST", headers: { authorization: options.auth ?? "Bearer " + TOKEN,
      "x-forwarded-proto": options.proto ?? "https" },
  }), { runtime: { node: { req: { socket: { remoteAddress: options.peer ?? "127.0.0.1" } } } } });
}
const AIRPORT = {ok:true,results:[{id:"airport:1",kind:"airport",name:"Antalya Airport",iata:"AYT"}]};
const HOTEL = {ok:true,results:[{id:"hotel:811",kind:"hotel",name:"Rixos Downtown Antalya Hotel"}]};
function network(test: boolean) {
  return vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(AIRPORT)).mockResolvedValueOnce(Response.json(HOTEL))
    .mockResolvedValueOnce(Response.json({ok:true,test,date:"2026-12-25",time:"14:00",passengers:2,
      vehicles:[{id:60,name:"Sedan",pricing:"per_vehicle",max_passengers:3,price:25.04,currency:"EUR"}],
      booking_url:"https://transferise.com/search?ref=p4"}));
}
describe("managed fixed Transferise quote check", () => {
  it("denies unauthorized, off-host, nonlocal, ambiguous or non-POST requests without outbound traffic", async () => {
    const f = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
    for (const r of [req(undefined,{auth:""}),req(undefined,{host:"example.test"}),req(undefined,{peer:"8.8.8.8"}),
      req(undefined,{proto:"http"}),req(undefined,{proto:"https, http"}),req(undefined,{method:"GET"}),
      req(TRANSFERISE_SANDBOX_CHECK+"?date=2026-12-30"),req("/__arf-quote-check/unknown")]) {
      expect((await transferiseQuoteCheck(r,env,true,f,reserve,NOW)).status).toBe(404);
    }
    expect((await transferiseQuoteCheck(req(),env,false,f,reserve,NOW)).status).toBe(404);
    expect((await transferiseQuoteCheck(req(),{...env,ARF_CLIENT_ID_SECRET:TOKEN},true,f,reserve,NOW)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();
  });
  it("requires all flags off, matching credential mode and a durable budget", async () => {
    const f=vi.fn<typeof fetch>(), reserve=vi.fn(()=>false);
    expect((await transferiseQuoteCheck(req(),{...env,TRANSFERISE_PUBLIC_ENABLED:"true"},true,f,reserve,NOW)).status).toBe(409);
    expect((await transferiseQuoteCheck(req(),{...env,TRANSFERISE_SANDBOX_API_KEY:PRODUCTION},true,f,reserve,NOW)).status).toBe(409);
    expect((await transferiseQuoteCheck(req(),env,true,f,reserve,NOW)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();expect(reserve).toHaveBeenCalledTimes(1);
  });
  it.each([[TRANSFERISE_SANDBOX_CHECK,true,SANDBOX],[TRANSFERISE_PRODUCTION_CHECK,false,PRODUCTION]] as const)(
    "uses only the selected credential and fixed read-only requests for %s",async(path,test,key)=>{
      const f=network(test),reserve=vi.fn(()=>true);
      const res=await transferiseQuoteCheck(req(path),env,true,f,reserve,NOW);
      expect(res.status).toBe(200);expect(res.headers.get("cache-control")).toContain("no-store");
      const raw=await res.text();expect(raw).not.toContain(key);expect(raw).not.toContain("https://transferise.com");
      expect(JSON.parse(raw)).toMatchObject({status:"ok",offerCount:1,pricesMinor:[2504],verifiedBookingLink:true,date:"2026-12-25"});
      expect(f.mock.calls.map(([u])=>new URL(String(u)).searchParams.get("action"))).toEqual(["places","places","quote"]);
      for(const [u,init] of f.mock.calls){
        expect(new URL(String(u)).origin+new URL(String(u)).pathname).toBe("https://transferise.com/api/widget.php");
        expect(init).toMatchObject({method:"GET",redirect:"manual",headers:{"X-Api-Key":key}});
        expect(String(u)).not.toContain(key);
      }
      expect(reserve).toHaveBeenCalledTimes(1);
    }
  );
  it("reports selection failures and rejects test responses for production",async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ok:true,results:[]}));
    const res=await transferiseQuoteCheck(req(),env,true,f,()=>true,NOW);
    expect(await res.json()).toMatchObject({status:"selection_unavailable",stage:"pickup_places",httpStatus:200});
    expect(f).toHaveBeenCalledTimes(1);
    const mismatch=await transferiseQuoteCheck(req(TRANSFERISE_PRODUCTION_CHECK),env,true,network(true),()=>true,NOW);
    expect(await mismatch.json()).toMatchObject({status:"environment_mismatch"});
  });
});
