import { describe, expect, it, vi } from "vitest";
import { getTransferProductionQuoteCheck, GETTRANSFER_PRODUCTION_CHECK } from "@/search/gettransfer-production-quote-check.server";
const TOKEN = "a".repeat(64);
const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
const KEY = "fake-production-provider-token";
const NOW = new Date("2026-12-04T12:00:00Z");
const env = {
  ARF_QUOTE_CHECK_TOKEN: TOKEN, ARF_CLIENT_ID_SECRET: "b".repeat(64),
  INTUI_PREVIEW_ACCESS_PASSWORD: "c".repeat(64), INTUI_PREVIEW_SESSION_SECRET: "d".repeat(64),
  GETTRANSFER_PRODUCTION_TOKEN: KEY, GETTRANSFER_SANDBOX_TOKEN: "different-sandbox-token",
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false", TRANSFERISE_PUBLIC_ENABLED: "false", ALPS2ALPS_PUBLIC_ENABLED: "false",
  INTUI_PREVIEW_ENABLED: "false", INTUI_LIVE_ENABLED: "false", GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "false",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "false", TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "false", ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "false",
};
function req(path = GETTRANSFER_PRODUCTION_CHECK, options: {host?:string;peer?:string;proto?:string;auth?:string;method?:string} = {}) {
  return Object.assign(new Request("http://" + (options.host ?? HOST) + path, {
    method: options.method ?? "POST", headers: { authorization: options.auth ?? "Bearer " + TOKEN,
      "x-forwarded-proto": options.proto ?? "https" },
  }), { runtime: { node: { req: { socket: { remoteAddress: options.peer ?? "127.0.0.1" } } } } });
}
describe("managed fixed GetTransfer production quote check", () => {
  it("denies unauthorized, off-host, nonlocal, ambiguous or non-POST requests", async () => {
    const f = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
    for (const r of [req(undefined,{auth:""}),req(undefined,{host:"example.test"}),req(undefined,{peer:"8.8.8.8"}),
      req(undefined,{proto:"http"}),req(undefined,{proto:"https, http"}),req(undefined,{method:"GET"}),
      req(GETTRANSFER_PRODUCTION_CHECK+"?date=2031-01-16"),req("/__arf-quote-check/alps-sandbox")]) {
      expect((await getTransferProductionQuoteCheck(r,env,true,f,reserve,NOW)).status).toBe(404);
    }
    expect((await getTransferProductionQuoteCheck(req(),env,false,f,reserve,NOW)).status).toBe(404);
    expect((await getTransferProductionQuoteCheck(req(),{...env,ARF_CLIENT_ID_SECRET:TOKEN},true,f,reserve,NOW)).status).toBe(404);
    expect(f).not.toHaveBeenCalled();expect(reserve).not.toHaveBeenCalled();
  });
  it("requires all flags off, distinct production token and durable quota", async () => {
    const f=vi.fn<typeof fetch>(), reserve=vi.fn(()=>false);
    for(const patch of [{GETTRANSFER_PRODUCTION_PREVIEW_ENABLED:"true"},{GETTRANSFER_PRODUCTION_TOKEN:""},{GETTRANSFER_SANDBOX_TOKEN:KEY},{GETTRANSFER_PRODUCTION_TOKEN:TOKEN}]){
      expect((await getTransferProductionQuoteCheck(req(),{...env,...patch},true,f,reserve,NOW)).status).toBe(409);
    }
    expect((await getTransferProductionQuoteCheck(req(),env,true,f,reserve,NOW)).status).toBe(429);
    expect(f).not.toHaveBeenCalled();expect(reserve).toHaveBeenCalledTimes(1);
  });
  it("makes one production GET and separates actual immediate prices from indicative minima", async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({result:"success",data:{success:true,prices:{
      economy:{min:"US$19",book_now:"US$48"},business:{min:"US$24"},comfort:{book_now:"US$62.50"},van:{book_now:"€50"}
    }}}));
    const reserve=vi.fn(()=>true);
    const res=await getTransferProductionQuoteCheck(req(),env,true,f,reserve,NOW);
    expect(res.status).toBe(200);expect(res.headers.get("cache-control")).toContain("no-store");
    const raw=await res.text();expect(raw).not.toContain(KEY);expect(raw).not.toContain(TOKEN);
    expect(JSON.parse(raw)).toMatchObject({status:"ok",providerSuccess:true,categoryCount:4,offerCount:2,
      pricesMinor:[4800,6250],indicativePriceCount:2,indicativePricesMinor:[1900,2400],withoutImmediatePriceCount:2,actionableOfferCount:0,dateTo:"2026-12-25T14:00:00+00:00"});
    expect(f).toHaveBeenCalledTimes(1);expect(reserve).toHaveBeenCalledTimes(1);
    const [u,init]=f.mock.calls[0]!;const url=new URL(String(u));
    expect(url.origin+url.pathname).toBe("https://gettransfer.com/api/route_info");
    expect(url.searchParams.get("currency")).toBe("USD");expect(url.searchParams.get("pax")).toBe("2");
    expect(url.searchParams.getAll("points[]")).toHaveLength(2);
    expect(init).toMatchObject({method:"GET",redirect:"manual",headers:{"X-ACCESS-TOKEN":KEY}});
    expect(String(u)).not.toContain(KEY);
  });
  it("does not promote indicative-only results into immediate quotes", async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({data:{success:true,prices:{
      economy:{min:"US$19"},business:{min:"US$24",book_now:"€55"}
    }}}));
    const res=await getTransferProductionQuoteCheck(req(),env,true,f,()=>true,NOW);
    expect(await res.json()).toMatchObject({status:"indicative_only",offerCount:0,pricesMinor:[],
      indicativePriceCount:2,indicativePricesMinor:[1900,2400],actionableOfferCount:0});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("classifies Cloudflare 403 by safe headers and never returns the response body",async()=>{
    const f=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(KEY,{status:403,
      headers:{"content-type":"text/html",server:"cloudflare","cf-ray":"7cafe1234abc-LHR"}}));
    const res=await getTransferProductionQuoteCheck(req(),env,true,f,()=>true,NOW);
    const raw=await res.text();expect(raw).not.toContain(KEY);
    expect(JSON.parse(raw)).toMatchObject({status:"forbidden",httpStatus:403,
      diagnostic:{responseKind:"html",cloudflare:true,cfRay:"7cafe1234abc-LHR"}});
    expect(f).toHaveBeenCalledTimes(1);
  });
  it("reports provider failure, 403, and redirects without retry or raw body", async()=>{
    for(const [response,status] of [[Response.json({data:{success:false,prices:{economy:{book_now:"US$48"}}}}),"provider_unsuccessful"],
      [new Response(KEY,{status:403}),"forbidden"],[new Response(null,{status:302}),"redirect_blocked"]] as const){
      const f=vi.fn<typeof fetch>().mockResolvedValueOnce(response);
      const r=await getTransferProductionQuoteCheck(req(),env,true,f,()=>true,NOW);
      const raw=await r.text();expect(raw).not.toContain(KEY);expect(JSON.parse(raw).status).toBe(status);expect(f).toHaveBeenCalledTimes(1);
    }
  });
});
