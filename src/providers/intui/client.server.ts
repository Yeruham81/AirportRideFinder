/**
 * Isolated server-only Intui GetAvailCar transport.
 *
 * Does not run from any route or registry. Explicitly gated behind both
 * INTUI_LIVE_ENABLED=true and a server-side INTUI_API_KEY. Never log request
 * bodies, tokens, or raw provider responses.
 *
 * Documentation: https://support.travelpayouts.com/hc/en-us/articles/360016804119-intui-travel-API
 * The documentation labels the search method GET but the concrete PHP example
 * sends JSON via POST with "apikey" in the body; this client follows that example.
 */
import { parseIntuiResponse, inspectIntuiEnvelope, summarizeIntuiResponseShape, selectIntuiAirportGroup, inspectIntuiComparisonEnvelope, hasVerifiedIntuiAirportGroup, type IntuiAirportGroupSelection, type IntuiResponseShape, type IntuiEnvelopeFailure, type IntuiParseResult } from "./response";
import {buildIntuiIgWireRequest,type IntuiGeoRequest} from "./request";
import { normalizeIntuiOffers, type IntuiNormalizationContext } from "./normalize";
import { extractIntuiBookingCandidates, emptyBookingLinkDiagnostics, type BookingLinkDiagnostics, type IntuiBookingCandidate } from "./booking-candidates.server";
import type { NormalizedTransferOffer } from "@/domain/types";

export const INTUI_MAX_RESPONSE_BYTES=1_000_000;
export const INTUI_GET_AVAIL_CAR_URL = "https://api.intui.travel/ver1_0/GetAvailCar/";

type IntuiEnvironment = {
  INTUI_API_KEY?: string | undefined;
  INTUI_LIVE_ENABLED?: string | undefined;
};

export type IntuiTransportResult =
  | { status: "disabled" | "missing_secret" | "unauthorized" | "wrong_params" | "timeout" | "network_error" }
  | {status:"malformed_response";reason?:IntuiEnvelopeFailure|"response_too_large"|"invalid_json"|"empty_response";responseShape?:IntuiResponseShape}
  | { status: "rate_limited"; retryAfterSeconds: number | null }
  | { status: "http_error"; httpStatus: number }
  | { status: "no_offers" | "unverified_price_contract"; data: IntuiParseResult }
  | { status: "ok"; offers: NormalizedTransferOffer[]; omittedCount: number; airportGroupSelection?:IntuiAirportGroupSelection };

/**
 * No default config enables this function. Tests inject a fake environment and
 * mock fetch. The real key must never be passed via query parameters or props.
 */
export async function fetchIntuiGetAvailCar(
  request: IntuiGeoRequest,
  options: {
    env?: IntuiEnvironment | undefined;
    fetchImpl?: typeof fetch | undefined;
    timeoutMs?: number | undefined;
    normalization?: IntuiNormalizationContext | undefined;
    signal?: AbortSignal | undefined;
    /** Internal server-only observer. Never include raw URLs in the legacy result. */
    includeResponseShape?: boolean;
    /** Independently resolved server-side IATA; not user-supplied response metadata. */
    expectedAirportIata?:string;
    requestMode?:"GEO"|"IG";
    strictComparison?:boolean;
    onBookingCandidates?: (candidates: IntuiBookingCandidate[], diagnostics: BookingLinkDiagnostics) => void;
  } = {},
): Promise<IntuiTransportResult> {
  const env = options.env ?? process.env;
  if (env.INTUI_LIVE_ENABLED !== "true") return { status: "disabled" };
  const apiKey = env.INTUI_API_KEY?.trim();
  if (!apiKey) return { status: "missing_secret" };

  // Defensive validation, even for calls that bypass the request builder.
  if (request.coordinatesType !== "GEO" || !["USD", "EUR"].includes(request.currency) ||
    !Number.isSafeInteger(request.adults) || request.adults < 1 ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:[0-5]\d:00$/.test(request.arrivalDateTime) ||
    Number(request.arrivalDateTime.slice(14, 16)) % 5 !== 0 ||
    [request.gpsLatR, request.gpsLatEnd].some((n) => !Number.isFinite(n) || Math.abs(n) > 90) ||
    [request.gpsLngR, request.gpsLngEnd].some((n) => !Number.isFinite(n) || Math.abs(n) > 180)
  ) return { status: "wrong_params" };

  const wire=options.requestMode==="IG"?buildIntuiIgWireRequest(request,options.expectedAirportIata):request;
  if(!wire)return {status:"wrong_params"};

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (options.signal?.aborted) return { status: "timeout" };
  options.signal?.addEventListener("abort", onAbort, { once: true });
  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 10_000, 100), 30_000);
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await (options.fetchImpl ?? fetch)(INTUI_GET_AVAIL_CAR_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ ...wire, apikey: apiKey }),
      // Cloudflare Workers rejects redirect:"error" before any network request.
      // "manual" is supported and never forwards the API key to a new host.
      redirect: "manual",
      signal: controller.signal,
    });
    // Never follow a redirect with the API key in the JSON body.
    // Report only an HTTP status, not the provider's Location header.
    if (response.status >= 300 && response.status < 400) {
      return { status: "http_error", httpStatus: response.status };
    }
    if (response.status === 401 || response.status === 403) return { status: "unauthorized" };
    if (response.status === 429) {
      const v = response.headers.get("retry-after");
      const retryAfterSeconds = v && /^\d{1,6}$/.test(v) ? Number(v) : null;
      return { status: "rate_limited", retryAfterSeconds };
    }
    if (!response.ok) return { status: "http_error", httpStatus: response.status };
    const contentLength=Number(response.headers.get("content-length"));
    if(Number.isFinite(contentLength)&&contentLength>INTUI_MAX_RESPONSE_BYTES){
      void response.body?.cancel().catch(()=>{});
      return {status:"malformed_response",reason:"response_too_large"};
    }
    if(!response.body)return {status:"malformed_response",reason:"empty_response"};
    const reader=response.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
    let raw="",bytes=0;
    try{
      while(true){
        const part=await reader.read();
        if(part.done)break;
        bytes+=part.value.byteLength;
        if(bytes>INTUI_MAX_RESPONSE_BYTES){
          void reader.cancel().catch(()=>{});
          return {status:"malformed_response",reason:"response_too_large"};
        }
        try{raw+=decoder.decode(part.value,{stream:true});}
        catch{void reader.cancel().catch(()=>{});return {status:"malformed_response",reason:"invalid_json"};}
      }
      try{raw+=decoder.decode();}
      catch{return {status:"malformed_response",reason:"invalid_json"};}
    }finally{reader.releaseLock();}
    if(!raw.trim())return {status:"malformed_response",reason:"empty_response"};
    let body: unknown;
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      return { status: "malformed_response",reason:"invalid_json" };
    }
    if(options.strictComparison&&options.requestMode==="IG")return {status:"wrong_params"};
    if(options.strictComparison&&(body as Record<string,unknown>|null)?.["status"]==="ok"){
      const envelope=inspectIntuiComparisonEnvelope(body,options.expectedAirportIata);
      if(envelope.kind==="error")return {status:"malformed_response",reason:envelope.reason};
    }
    const selection=options.strictComparison?{body,selection:undefined}:selectIntuiAirportGroup(body,options.expectedAirportIata);
    body=selection.body;
    const parsed = parseIntuiResponse(body, request);
    if (parsed.status === "authorization_error") return { status: "unauthorized" };
    if (parsed.status === "wrong_params") return { status: "wrong_params" };
    if(parsed.status==="malformed_response"){
      const root=body!==null&&typeof body==="object"&&!Array.isArray(body)?body as Record<string,unknown>:null;
      const envelope=inspectIntuiEnvelope(body);
      return {status:"malformed_response",reason:!root?"invalid_response_root":root["status"]!=="ok"?"unexpected_provider_status":envelope.kind==="error"?envelope.reason:"invalid_response_root",...(options.includeResponseShape?{responseShape:summarizeIntuiResponseShape(body,options.expectedAirportIata,request)}:{})};
    }
    if(options.requestMode==="IG"&&parsed.status==="unverified_price_contract"&&!hasVerifiedIntuiAirportGroup(body,options.expectedAirportIata)){
      return {status:"malformed_response",reason:"airport_identity_unverified",...(options.includeResponseShape?{responseShape:summarizeIntuiResponseShape(body,options.expectedAirportIata,request)}:{})};
    }
    if (options.normalization && parsed.status === "unverified_price_contract") {
      const normalized = normalizeIntuiOffers(body, request, options.normalization);
      if (normalized.status === "ok") {
        if(options.onBookingCandidates){
          const diagnostics=emptyBookingLinkDiagnostics();
          const candidates=extractIntuiBookingCandidates(body,normalized.offers,apiKey,diagnostics);
          options.onBookingCandidates(candidates,diagnostics);
        }
        return { status: "ok", offers: normalized.offers, omittedCount: normalized.omittedCount,...(selection.selection?{airportGroupSelection:selection.selection}:{}) };
      }
    }
    // Without a trusted context, do not expose even normalized quotes.
    return { status: parsed.status, data: parsed };
  } catch (error) {
    return controller.signal.aborted || (error as { name?: string })?.name === "AbortError"
      ? { status: "timeout" }
      : { status: "network_error" };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
