/** Temporary stage 4e.2 private fixed-route GetTransfer production probe. */
import { normalizeClientIp } from "./client-identity.server";
import { isManagedHosting } from "./managed-hosting-policy.server";
import { consumeManagedPreviewBudget } from "./managed-budget-bridge.server";
import { productionRouteInfo } from "@/providers/gettransfer/production-client.server";
import { buildGetTransferPreviewQuery } from "@/providers/gettransfer/preview-query";
import { parseFormattedAmount } from "@/providers/gettransfer/route-info";

const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
export const GETTRANSFER_PRODUCTION_CHECK = "/__arf-quote-check/gettransfer-production";
const FLAGS = [
  "PUBLIC_TRANSFER_SEARCH_ENABLED", "TRANSFERISE_PUBLIC_ENABLED", "ALPS2ALPS_PUBLIC_ENABLED",
  "INTUI_PREVIEW_ENABLED", "INTUI_LIVE_ENABLED", "GETTRANSFER_SANDBOX_PREVIEW_ENABLED",
  "GETTRANSFER_PRODUCTION_PREVIEW_ENABLED", "TRANSFERISE_SANDBOX_PREVIEW_ENABLED",
  "TRANSFERISE_PRODUCTION_PREVIEW_ENABLED", "ALPS2ALPS_SANDBOX_PREVIEW_ENABLED",
] as const;
type Env = Record<string, string | undefined>;
function response(status: number, data?: object) {
  return new Response(data ? JSON.stringify(data) : "Not found", {
    status, headers: {
      "Content-Type": data ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
      "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
    },
  });
}
function matchesToken(actual: string, expected: string) {
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}
export async function getTransferProductionQuoteCheck(
  request: Request, env: Env = process.env, managed = isManagedHosting(),
  fetcher: typeof fetch = fetch,
  reserve = () => consumeManagedPreviewBudget("login", undefined, Date.now()),
  now = new Date(),
): Promise<Response> {
  const url = new URL(request.url);
  const native = request as Request & {
    runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } };
  };
  const peer = normalizeClientIp(native.runtime?.node?.req?.socket?.remoteAddress);
  const localPeer = peer === "127.0.0.1" || peer === "::1";
  const secure = url.protocol === "https:" ||
    (url.protocol === "http:" && request.headers.get("x-forwarded-proto") === "https");
  const token = env["ARF_QUOTE_CHECK_TOKEN"];
  if (!managed || url.pathname !== GETTRANSFER_PRODUCTION_CHECK || url.hostname !== HOST || url.port || !localPeer || !secure ||
      url.search || request.method !== "POST" || !token || !/^[a-f0-9]{64}$/.test(token) ||
      token === env["ARF_CLIENT_ID_SECRET"] || token === env["INTUI_PREVIEW_ACCESS_PASSWORD"] ||
      token === env["INTUI_PREVIEW_SESSION_SECRET"] ||
      !matchesToken(request.headers.get("authorization") ?? "", "Bearer " + token)) return response(404);
  if (!FLAGS.every(flag => env[flag] === "false")) return response(409, { status: "activation_flags_not_off" });
  const supplierToken = env["GETTRANSFER_PRODUCTION_TOKEN"]?.trim();
  if (!supplierToken || supplierToken === env["GETTRANSFER_SANDBOX_TOKEN"]?.trim() ||
      supplierToken === token) return response(409, { status: "invalid_production_token" });
  const input = {
    routeId: "london",
    date: new Date(now.getTime() + 21 * 86_400_000).toISOString().slice(0, 10),
    time: "14:00", passengers: 2,
  };
  const prepared = buildGetTransferPreviewQuery(input, now);
  if (!prepared) return response(409, { status: "invalid_fixed_route" });
  if (!reserve()) return response(429, { status: "budget_denied_or_unavailable" });
  const context = { mode: "production", route: "Heathrow Airport to Central London",
    date: input.date, time: input.time, passengers: input.passengers,
    dateTo: prepared.dateTo, currency: prepared.query.currency };
  try {
    // Bound the complete response lifetime, including body consumption.
    // The existing production client enforces a fixed GET-only origin and no redirects.
    const deadline = AbortSignal.timeout(12_000);
    const boundedFetch: typeof fetch = async (url, init) => {
      const res = await fetcher(url, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline });
      if (!res.ok) { await res.body?.cancel(); return new Response(null, { status: res.status, headers: res.headers }); }
      const reader = res.body?.getReader();
      if (!reader) throw Error("missing body");
      const chunks: Uint8Array[] = [];
      let bytes = 0;
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > 512_000) { await reader.cancel(); throw Error("response too large"); }
          chunks.push(part.value);
        }
      } finally { reader.releaseLock(); }
      const body = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      return new Response(body, { status: res.status, headers: res.headers });
    };
    const result = await productionRouteInfo(prepared.query, { token: supplierToken, fetchImpl: boundedFetch, timeoutMs: 12_000 });
    if (result.status !== "ok") return response(200, {
      ...context, status: deadline.aborted ? "timeout" : result.status,
      ...("httpStatus" in result ? { httpStatus: result.httpStatus } : {}),
      ...("retryAfterSeconds" in result ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
      ...(result.status === "forbidden" ? { diagnostic: { responseKind: result.diagnostic.responseKind,
        cloudflare: result.diagnostic.cloudflare,
        cfRay: result.diagnostic.cfRay && !result.diagnostic.cfRay.includes(supplierToken) &&
          !result.diagnostic.cfRay.includes(token) ? result.diagnostic.cfRay : null } } : {}),
    });
    const diagnostics = result.diagnostics;
    const categories = diagnostics.success === true ? diagnostics.prices : [];
    const pricesMinor = categories.flatMap(p => p.bookNow?.amount && p.bookNow.amount.minor > 0
      ? [p.bookNow.amount.minor] : []).sort((a,b) => a-b);
    const indicativePricesMinor = categories.flatMap(p => {
      const amount = parseFormattedAmount(p.indicativeMin, prepared.query.currency ?? null)?.amount;
      return amount && amount.minor > 0 ? [amount.minor] : [];
    }).sort((a,b) => a-b);
    return response(200, {
      ...context, status: diagnostics.success !== true ? "provider_unsuccessful" : pricesMinor.length ? "ok" :
        indicativePricesMinor.length ? "indicative_only" : "no_offers",
      httpStatus: result.httpStatus, providerSuccess: diagnostics.success,
      categoryCount: diagnostics.prices.length, offerCount: pricesMinor.length, pricesMinor,
      indicativePriceCount: indicativePricesMinor.length, indicativePricesMinor,
      withoutImmediatePriceCount: diagnostics.prices.filter(p => !(p.bookNow?.amount && p.bookNow.amount.minor > 0)).length,
      actionableOfferCount: 0,
    });
  } catch { return response(200, { ...context, status: "unexpected_failure" }); }
}
