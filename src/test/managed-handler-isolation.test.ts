import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state=vi.hoisted(()=>({
  getCookie:vi.fn(),setCookie:vi.fn(),deleteCookie:vi.fn(),header:vi.fn(),
  publicBudget:vi.fn(()=>false),previewBudget:vi.fn(()=>false),
}));
vi.mock("@tanstack/react-start",()=>({
  createServerFn:()=>{
    let validate=(value:unknown)=>value;
    const builder={
      validator:(fn:typeof validate)=>{validate=fn;return builder;},
      handler:(fn:(input:{data:unknown})=>unknown)=>(input?:{data:unknown})=>fn({data:validate(input?.data)}),
    };
    return builder;
  },
}));
vi.mock("@tanstack/react-start/server",()=>({
  getCookie:state.getCookie,setCookie:state.setCookie,deleteCookie:state.deleteCookie,setResponseHeader:state.header,
  getRequest:()=>new Request("https://www.airportridefinder.com/",{headers:{"x-real-ip":"8.8.8.8","cf-connecting-ip":"8.8.8.8"}}),
  getRequestHeader:(name:string)=>name==="origin"?"https://www.airportridefinder.com":undefined,
}));
vi.mock("@/search/managed-budget-bridge.server",()=>({
  consumeManagedPublicBudget:state.publicBudget,consumeManagedPreviewBudget:state.previewBudget,
}));
import * as live from "@/search/live-transferise.functions";
import * as alps from "@/search/alps-sandbox.functions";
import * as gt from "@/search/gettransfer-preview.functions";
import * as gp from "@/search/gettransfer-production-preview.functions";
import * as intui from "@/search/intui-preview.functions";
import * as ts from "@/search/transferise-preview.functions";
import * as tp from "@/search/transferise-production-preview.functions";
import { createPreviewSession } from "@/search/intui-preview-security";
import { GETTRANSFER_PREVIEW_ROUTES } from "@/providers/gettransfer/preview-query";

const PASSWORD="fake-managed-handler-password-not-a-real-secret";
const SESSION="fake-managed-handler-session-not-a-real-secret";
const DATE="2031-01-16",TIME="14:00";
const trip={from:{id:"airport:1",query:"Antalya"},to:{id:"hotel:811",query:"Rixos"},
  date:DATE,time:TIME,passengers:2,currency:"EUR" as const,pickupTimeZone:"Europe/Istanbul"};
const simple={date:DATE,time:TIME,passengers:2};
const password={password:PASSWORD};
const query={query:"Antalya"};
const disabled={kind:"disabled"};
const placesDisabled={kind:"error",code:"disabled"};
const unavailable={kind:"error",code:"unavailable"};
const fetchGuard=vi.fn(async()=>{throw Error("Unexpected upstream call in managed isolation test");});
const flags=["PUBLIC_TRANSFER_SEARCH_ENABLED","TRANSFERISE_PUBLIC_ENABLED","ALPS2ALPS_PUBLIC_ENABLED",
  "INTUI_PREVIEW_ENABLED","INTUI_LIVE_ENABLED","GETTRANSFER_SANDBOX_PREVIEW_ENABLED","GETTRANSFER_PRODUCTION_PREVIEW_ENABLED",
  "TRANSFERISE_SANDBOX_PREVIEW_ENABLED","TRANSFERISE_PRODUCTION_PREVIEW_ENABLED","ALPS2ALPS_SANDBOX_PREVIEW_ENABLED"];
beforeEach(async()=>{
  vi.clearAllMocks();
  vi.stubGlobal("crypto",webcrypto);
  vi.stubGlobal("fetch",fetchGuard);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2031-01-01T12:00:00Z"));
  vi.stubEnv("ARF_MANAGED_NODE","true");
  vi.stubEnv("ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED",undefined);
  vi.stubEnv("ARF_MANAGED_ALPS_PUBLIC_ENABLED",undefined);
  for(const flag of flags)vi.stubEnv(flag,"true");
  for(const [key,value] of Object.entries({
    TRANSFERISE_PRODUCTION_API_KEY:"tfx_fake_managed_live",
    TRANSFERISE_SANDBOX_API_KEY:"tfx_test_fake_managed",
    GETTRANSFER_SANDBOX_TOKEN:"fake-managed-gt-sandbox",
    GETTRANSFER_PRODUCTION_TOKEN:"fake-managed-gt-production",
    INTUI_API_KEY:"fake-managed-intui",
    ALPS2ALPS_SANDBOX_API_KEY:"fake-managed-alps-key",
    ALPS2ALPS_SANDBOX_API_SECRET:"fake-managed-alps-secret",
    INTUI_PREVIEW_ACCESS_PASSWORD:PASSWORD,INTUI_PREVIEW_SESSION_SECRET:SESSION,
    ARF_CLIENT_ID_SECRET:"d".repeat(64),
  }))vi.stubEnv(key,value);
  const signed=await createPreviewSession({accessPassword:PASSWORD,sessionSecret:SESSION});
  expect(signed).toBeTruthy();
  state.getCookie.mockReturnValue(signed);
});
afterEach(()=>{
  vi.unstubAllEnvs();vi.unstubAllGlobals();vi.useRealTimers();
});
describe("All managed server handlers remain isolated with hostile flags and credentials",()=>{
  it("denies public availability, places and quote handlers",async()=>{
    expect(await live.getLiveSearchAvailability()).toEqual({enabled:false,providers:[]});
    expect(await live.getLiveTransferisePlaces({data:query})).toEqual(unavailable);
    expect(await live.searchLiveTransferise({data:trip})).toEqual(unavailable);
    expect(state.header).toHaveBeenCalledWith("Cache-Control","no-store, private");
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(state.publicBudget).not.toHaveBeenCalled();
  });
  it("denies all six private previews before checking sessions, quotas or upstream requests",async()=>{
    const route={...simple,routeId:GETTRANSFER_PREVIEW_ROUTES[0]!.id};
    const calls=[
      [()=>alps.getAlpsSandboxStatus(),disabled],
      [()=>alps.unlockAlpsSandbox({data:password}),disabled],
      [()=>alps.searchAlpsSandbox({data:simple}),disabled],
      [()=>gt.getGetTransferPreviewStatus(),disabled],
      [()=>gt.unlockGetTransferPreview({data:password}),disabled],
      [()=>gt.searchGetTransferPreview({data:route}),disabled],
      [()=>gp.getGetTransferProductionPreviewStatus(),disabled],
      [()=>gp.unlockGetTransferProductionPreview({data:password}),disabled],
      [()=>gp.searchGetTransferProductionPreview({data:route}),disabled],
      [()=>intui.unlockIntuiPreview({data:password}),disabled],
      [()=>intui.loadIntuiPreview({data:{from:"lhr",to:"central-london",date:DATE,time:TIME,pax:2,bags:2}}),disabled],
      [()=>ts.getTransferisePreviewStatus(),disabled],
      [()=>ts.unlockTransferisePreview({data:password}),disabled],
      [()=>ts.getTransferisePlaces({data:query}),placesDisabled],
      [()=>ts.searchTransferisePreview({data:trip}),disabled],
      [()=>tp.getTransferiseProductionPreviewStatus(),disabled],
      [()=>tp.unlockTransferiseProductionPreview({data:password}),disabled],
      [()=>tp.getTransferiseProductionPlaces({data:query}),placesDisabled],
      [()=>tp.searchTransferiseProductionPreview({data:trip}),disabled],
    ] as const;
    for(const [call,expected] of calls)expect(await call()).toEqual(expected);
    expect(state.header).toHaveBeenCalledTimes(calls.length*2);
    expect(state.header).toHaveBeenCalledWith("Cache-Control","no-store, private");
    expect(state.header).toHaveBeenCalledWith("X-Robots-Tag","noindex, nofollow");
    expect(state.getCookie).not.toHaveBeenCalled();
    expect(state.setCookie).not.toHaveBeenCalled();
    expect(state.previewBudget).not.toHaveBeenCalled();
    expect(fetchGuard).not.toHaveBeenCalled();
  });
  it("allows only sign-out cookie deletion without granting access",async()=>{
    for(const call of [alps.lockAlpsSandbox,gt.lockGetTransferPreview,gp.lockGetTransferProductionPreview,
      intui.lockIntuiPreview,ts.lockTransferisePreview,tp.lockTransferiseProductionPreview]){
      expect(await call()).toEqual({kind:"signed_out"});
    }
    expect(state.deleteCookie).toHaveBeenCalledTimes(6);
    expect(state.setCookie).not.toHaveBeenCalled();
    expect(fetchGuard).not.toHaveBeenCalled();
  });
});
