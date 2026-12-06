/**
 * Authenticated, read-only Intui Preview server functions.
 * Every data-bearing handler checks an HMAC-signed HttpOnly cookie itself.
 *
 * Defense in depth: session, login throttling, bounded request limit and
 * global feature flags. Per-instance limits MUST be paired with a WAF or a
 * shared distributed limiter on any public-facing deployment.
 */
import { createServerFn } from "@tanstack/react-start";
import { isManagedHosting, providerAccessPermitted } from "./managed-hosting-policy.server";
import { deleteCookie, getCookie, setCookie, setResponseHeader, getRequest, getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { managedGeocodingReady } from "./global-location-policy.server";
import { quoteReferencePrecision } from "@/domain/global-location";
import { getAirportCatalog } from "./airport-catalog.server";
import { searchGeoapify } from "./global-record.server";
import { getGlobalGetTransferStartingPrices } from "@/providers/gettransfer/global-diagnostic.server";
import { getGlobalIntuiDiagnostic } from "@/providers/intui/global-diagnostic.server";
import { LOCATIONS } from "@/data/locations";
import { createIntuiAdapter } from "@/providers/intui/adapter.server";
import { searchTransfers } from "@/search/orchestrator";
import { buildRequest } from "@/search/validation";
import { previewFailureCode } from "./intui-preview-errors";
import {
  checkPreviewPassword,
  consumePreviewLimit,
  createPreviewSession,
  previewSecretsReady,
  verifyPreviewSession,
} from "./intui-preview-security";

const COOKIE = "__Host-arf-intui-preview";
const cookieSettings = {
  httpOnly: true,
  secure: true,
  sameSite: "strict",
  path: "/",
} as const;

const previewSearchSchema = z.object({
  from: z.string().max(64),
  to: z.string().max(64),
  date: z.string().max(64),
  time: z.string().max(64),
  pax: z.number().int().min(1).max(16),
  bags: z.number().int().min(0).max(16),
}).strict();

function managedIntuiDiagnosticEnabled() {
  return isManagedHosting() && managedGeocodingReady() && process.env["ARF_MANAGED_INTUI_DIAGNOSTIC_ENABLED"] === "true" &&
    getRequestHeader("origin") === "https://www.airportridefinder.com" && new URL(getRequest().url).hostname === "www.airportridefinder.com";
}
function previewConfigured() {
  return (providerAccessPermitted() || managedIntuiDiagnosticEnabled()) && process.env["INTUI_PREVIEW_ENABLED"] === "true" &&
    process.env["INTUI_LIVE_ENABLED"] === "true" &&
    !!process.env["INTUI_API_KEY"]?.trim();
}

function secrets() {
  return {
    accessPassword: process.env["INTUI_PREVIEW_ACCESS_PASSWORD"],
    sessionSecret: process.env["INTUI_PREVIEW_SESSION_SECRET"],
  };
}

function preventCaching() {
  setResponseHeader("Cache-Control", "no-store, private");
  setResponseHeader("X-Robots-Tag", "noindex, nofollow");
}

export const unlockIntuiPreview = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ password: z.string().min(1).max(512) }).strict().parse(input))
  .handler(async ({ data }) => {
    preventCaching();
    const config = secrets();
    if (!previewConfigured() || !previewSecretsReady(config)) {
      return { kind: "disabled" as const };
    }
    if (!consumePreviewLimit("login", undefined)) {
      return { kind: "rate_limited" as const };
    }
    if (!await checkPreviewPassword(data.password, config)) {
      return { kind: "rejected" as const };
    }
    const token = await createPreviewSession(config);
    if (!token) return { kind: "rejected" as const };
    setCookie(COOKIE, token, { ...cookieSettings, maxAge: 30 * 60 });
    return { kind: "authenticated" as const };
  });

export const lockIntuiPreview = createServerFn({ method: "POST" })
  .handler(async () => {
    preventCaching();
    deleteCookie(COOKIE, cookieSettings);
    return { kind: "signed_out" as const };
  });

export const loadIntuiPreview = createServerFn({ method: "POST" })
  // Missing/invalid URL parameters are normal on a preview landing page.
  // Keep strict schema validation, but return a safe sentinel instead of
  // throwing before the disabled/configuration/authentication gates run.
  .validator((input: unknown) => {
    const parsed = previewSearchSchema.safeParse(input);
    return parsed.success ? parsed.data : null;
  })
  .handler(async ({ data }) => {
    preventCaching();
    if (!previewConfigured()) {
      return { kind: "disabled" as const };
    }
    const config = secrets();
    if (!previewSecretsReady(config)) {
      return { kind: "unconfigured" as const };
    }
    const token = getCookie(COOKIE);
    if (!await verifyPreviewSession(token, config)) {
      return { kind: "authentication_required" as const };
    }

    if (data === null) return { kind: "invalid" as const, errors: {} };
    const built = buildRequest(data);
    if (!built.ok) return { kind: "invalid" as const, errors: built.errors };
    if (!consumePreviewLimit("search", token)) {
      return { kind: "rate_limited" as const };
    }

    // One vendor only. Never call getAdapters() or include fictional offers.
    const adapter = createIntuiAdapter(LOCATIONS, { enabled: true, timeoutMs: 9000 });
    const response = await searchTransfers(built.request, {
      adapters: [adapter], timeoutMs: 11000,
    });
    const status = response.results[0]?.status;
    if (status === "no_offers") return { kind: "no_offers" as const };
    if (status !== "ok") {
      return {
        kind: "error" as const,
        code: previewFailureCode(response.results[0]),
      };
    }
    return {
      kind: "ok" as const,
      // Never return provider raw links, credentials or actionable offers.
      offers: response.offers.filter((offer) =>
        offer.providerId === "intui" && offer.source === "live" && !offer.actionable
      ),
    };
  });

const globalIdentity=z.object({
  id:z.string().max(524).regex(/^(?:ourairports\|[1-9]\d{0,15}|geoapify\|[^\u0000-\u001f\u007f]{1,512})$/),
  query:z.string().trim().min(2).max(100),mode:z.enum(["autocomplete","forward"]),
  countryBias:z.string().regex(/^[a-z]{2}$/).optional(),
}).strict();
const count=z.number().int().min(0).max(16);
export const searchGlobalIntuiDiagnostic=createServerFn({method:"POST"})
  .validator((input:unknown)=>z.object({
    from:globalIdentity,to:globalIdentity,date:z.string().max(32),time:z.string().max(32),
    adults:count,children:count,infants:count,childSeats:count,boosters:count,luggage:count,skiBags:count,currency:z.enum(["EUR","GBP","USD"]),requestMode:z.enum(["GEO","IG"]).optional(),
  }).strict().parse(input))
  .handler(async({data})=>{
    preventCaching();
    if(!previewConfigured()||!managedIntuiDiagnosticEnabled())return {kind:"disabled" as const};
    const config=secrets();const session=getCookie(COOKIE);
    if(!previewSecretsReady(config)||!await verifyPreviewSession(session,config))return {kind:"authentication_required" as const};
    if(!consumePreviewLimit("search",session))return {kind:"rate_limited" as const};
    return getGlobalIntuiDiagnostic(data);
  });


// Client POST status, not the SSR loader: canonical Origin is required.
// Public global UI and public supplier flags are not required for this test.
export const getManagedGlobalDiagnosticStatus = createServerFn({method:"POST"}).handler(async()=>{
  preventCaching();
  if(!managedIntuiDiagnosticEnabled() || !previewConfigured() || !previewSecretsReady(secrets()))return {kind:"disabled" as const};
  if(!await verifyPreviewSession(getCookie(COOKIE),secrets()))return {kind:"authentication_required" as const};
  return {kind:"authenticated" as const,
    getTransfer:process.env["ARF_MANAGED_GETTRANSFER_DIAGNOSTIC_ENABLED"]==="true" &&
      process.env["GETTRANSFER_PRODUCTION_PREVIEW_ENABLED"]==="true" && !!process.env["GETTRANSFER_PRODUCTION_TOKEN"]?.trim(),
    links:process.env["ARF_INTUI_TP_LINK_DIAGNOSTIC_ENABLED"]==="true" &&
      !!process.env["TRAVELPAYOUTS_API_TOKEN"]?.trim() && /^[1-9]\d{0,11}$/.test(process.env["TRAVELPAYOUTS_MARKER"]??""),
  };
});
export const searchPrivateGlobalLocations=createServerFn({method:"POST"})
  .validator((input:unknown)=>z.object({query:z.string().trim().min(2).max(100),mode:z.enum(["autocomplete","forward"]),countryBias:z.string().regex(/^[a-z]{2}$/).optional()}).strict().parse(input))
  .handler(async({data})=>{
    preventCaching();
    if(!managedIntuiDiagnosticEnabled()||!previewConfigured())return {kind:"error" as const,code:"disabled"};
    const session=getCookie(COOKIE);
    if(!await verifyPreviewSession(session,secrets()))return {kind:"error" as const,code:"authentication_required"};
    if(!consumePreviewLimit("autocomplete",session))return {kind:"error" as const,code:"rate_limited"};
    const airports=getAirportCatalog().search(data.query,data.countryBias);
    const geo=data.query.length>=3?await searchGeoapify({
      query:data.query,mode:data.mode,...(data.countryBias?{countryBias:data.countryBias}:{}),
    }):null;
    if(!airports.length && geo?.kind==="error")return geo;
    return {kind:"ok" as const,airports,places:geo?.kind==="ok"?geo.places.filter(p=>quoteReferencePrecision(p)!==null):[]};
  });
export const searchPrivateGetTransferStartingPrices=createServerFn({method:"POST"})
  .validator((input:unknown)=>z.object({
    from:globalIdentity,to:globalIdentity,date:z.string().max(32),time:z.string().max(32),
    adults:count,children:count,infants:count,childSeats:count,boosters:count,luggage:count,skiBags:count,currency:z.enum(["EUR","GBP","USD"]),
  }).strict().parse(input))
  .handler(async({data})=>{
    preventCaching();
    if(!managedIntuiDiagnosticEnabled()||!previewConfigured()||
      process.env["ARF_MANAGED_GETTRANSFER_DIAGNOSTIC_ENABLED"]!=="true"||
      process.env["GETTRANSFER_PRODUCTION_PREVIEW_ENABLED"]!=="true"||
      !process.env["GETTRANSFER_PRODUCTION_TOKEN"]?.trim())return {kind:"error" as const,code:"disabled"};
    const session=getCookie(COOKIE);
    if(!await verifyPreviewSession(session,secrets()))return {kind:"error" as const,code:"authentication_required"};
    if(!consumePreviewLimit("search",session))return {kind:"error" as const,code:"rate_limited"};
    return getGlobalGetTransferStartingPrices(data);
  });
