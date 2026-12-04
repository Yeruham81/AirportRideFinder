import { describe, expect, it, vi } from "vitest";
import { alpsPublicQuoteCheck, ALPS_PUBLIC_CHECK } from "@/search/alps-public-quote-check.server";
import { alpsResponseForUrl } from "./alps-public-fixtures";
const TOKEN = "a".repeat(64);
const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
const env = {
  ARF_QUOTE_CHECK_TOKEN: TOKEN, ARF_CLIENT_ID_SECRET: "b".repeat(64),
  INTUI_PREVIEW_ACCESS_PASSWORD: "c".repeat(64), INTUI_PREVIEW_SESSION_SECRET: "d".repeat(64),
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false", TRANSFERISE_PUBLIC_ENABLED: "false", ALPS2ALPS_PUBLIC_ENABLED: "false",
  INTUI_PREVIEW_ENABLED: "false", INTUI_LIVE_ENABLED: "false", GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "false",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "false", TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "false", ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "false",
};
function req(path = ALPS_PUBLIC_CHECK, options: {host?:string;peer?:string;proto?:string;auth?:string;method?:string} = {}) {
  return Object.assign(new Request("http://" + (options.host ?? HOST) + path, {
    method: options.method ?? "POST", headers: { authorization: options.auth ?? "Bearer " + TOKEN,
      "x-forwarded-proto": options.proto ?? "https" },
  }), { runtime: { node: { req: { socket: { remoteAddress: options.peer ?? "127.0.0.1" } } } } });
}
describe("managed fixed Alps public quote check", () => {
  it("denies unauthorized, off-host, nonlocal, ambiguous and non-POST requests", async () => {
    const f = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
    for (const r of [req(undefined,{auth:""}),req(undefined,{host:"example.test"}),req(undefined,{peer:"8.8.8.8"}),
      req(undefined,{proto:"http"}),req(undefined,{proto:"https, http"}),req(undefined,{method:"GET"}),
      req(ALPS_PUBLIC_CHECK+"?date=2031-01-16"),req("/__arf-quote-check/transferise-production")]) {
      expect((await alpsPublicQuoteCheck(r,env,true,f,reserve)).status).toBe(404);
    }
    expect((await alpsPublicQuoteCheck(req(),env,false,f,reserve)).status).toBe(404);
    expect((await alpsPublicQuoteCheck(req(),{...env,ARF_CLIENT_ID_SECRET:TOKEN},true,f,reserve)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();
  });
  it("requires all flags off and a durable budget", async () => {
    const f=vi.fn<typeof fetch>(), reserve=vi.fn(()=>false);
    expect((await alpsPublicQuoteCheck(req(),{...env,ALPS2ALPS_PUBLIC_ENABLED:"true"},true,f,reserve)).status).toBe(409);
    expect((await alpsPublicQuoteCheck(req(),env,true,f,reserve)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();expect(reserve).toHaveBeenCalledTimes(1);
  });
  it.each(["winter","summer"] as const)("checks the fixed basket and referral in %s",async mode=>{
    const f=vi.fn<typeof fetch>(async url=>Response.json(alpsResponseForUrl(String(url),mode)));
    const reserve=vi.fn(()=>true);
    const res=await alpsPublicQuoteCheck(req(),env,true,f,reserve);
    expect(res.status).toBe(200); expect(res.headers.get("cache-control")).toContain("no-store");
    const raw=await res.text(); expect(raw).not.toContain(TOKEN);expect(raw).not.toContain("https://booking.alps2alps.com");
    expect(JSON.parse(raw)).toMatchObject({status:"ok",bagMode:mode,offerCount:1,pricesMinor:[27249],
      supplierNormalSuitcases:mode==="winter"?0:2,supplierSkiBags:mode==="winter"?2:0,
      verifiedBookingLinkCount:1,verifiedQuoteLink:true,discountPercent:5});
    expect(f).toHaveBeenCalledTimes(2);expect(reserve).toHaveBeenCalledTimes(1);
    for(const [u,init] of f.mock.calls){
      const url=new URL(String(u));expect(url.origin+url.pathname).toBe("https://booking.alps2alps.com/api/public/v1/transfer-options");
      expect(url.searchParams.get("from")).toBe("airport-1");expect(url.searchParams.get("to")).toBe("resort-11");
      expect(url.searchParams.get("pc")).toBe("AIRPORTRIDEFINDER");
      expect(init).toMatchObject({method:"GET",redirect:"error",credentials:"omit"});
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
    }
    expect(new URL(String(f.mock.calls[0]![0])).searchParams.has("luggage")).toBe(false);
  });
  it("does not retry a failed discovery or expose the raw response",async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response("private detail",{status:503}));
    const res=await alpsPublicQuoteCheck(req(),env,true,f,()=>true);
    const raw=await res.text();expect(raw).not.toContain("private detail");
    expect(JSON.parse(raw)).toMatchObject({status:"http_error",httpStatus:503});expect(f).toHaveBeenCalledTimes(1);
  });
});
