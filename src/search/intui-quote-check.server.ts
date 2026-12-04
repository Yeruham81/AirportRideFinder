/** Temporary stage 4e.3 private fixed-route Intui quote probe. */
import { normalizeClientIp } from "./client-identity.server";
import { isManagedHosting } from "./managed-hosting-policy.server";
import { consumeManagedPreviewBudget } from "./managed-budget-bridge.server";
import { fetchIntuiGetAvailCar } from "@/providers/intui/client.server";
import { buildIntuiGeoRequest } from "@/providers/intui/request";
import { getLocation } from "@/data/locations";
import { buildRequest } from "./validation";

const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
export const INTUI_CHECK = "/__arf-quote-check/intui";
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
export async function intuiQuoteCheck(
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
  if (!managed || url.pathname !== INTUI_CHECK || url.hostname !== HOST || url.port || !localPeer || !secure ||
      url.search || request.method !== "POST" || !token || !/^[a-f0-9]{64}$/.test(token) ||
      token === env["ARF_CLIENT_ID_SECRET"] || token === env["INTUI_PREVIEW_ACCESS_PASSWORD"] ||
      token === env["INTUI_PREVIEW_SESSION_SECRET"] ||
      !matchesToken(request.headers.get("authorization") ?? "", "Bearer " + token)) return response(404);
  if (!FLAGS.every(flag => env[flag] === "false")) return response(409, { status: "activation_flags_not_off" });
  const apiKey = env["INTUI_API_KEY"]?.trim();
  if (!apiKey || apiKey === token) return response(409, { status: "invalid_intui_key" });
  const date = new Date(now.getTime() + 21 * 86_400_000).toISOString().slice(0,10);
  const input = { from: "lhr", to: "central-london", date, time: "14:00", pax: 2, bags: 2 };
  const built = buildRequest(input, now);
  const pickup = getLocation(input.from), dropoff = getLocation(input.to);
  if (!built.ok || !pickup || !dropoff) return response(409, { status: "invalid_fixed_route" });
  if (!reserve()) return response(429, { status: "budget_denied_or_unavailable" });
  const context = { mode: "private", route: "Heathrow Airport to Central London",
    date, time: input.time, passengers: input.pax, luggage: input.bags, currency: "USD" };
  try {
    const query = buildIntuiGeoRequest(built.request, pickup, dropoff);
    // Intui GetAvailCar is a quote-only POST, not a booking operation.
    // Keep the per-call enable local and do not change the process flags.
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
          if (bytes > 1_000_000) { await reader.cancel(); throw Error("response too large"); }
          chunks.push(part.value);
        }
      } finally { reader.releaseLock(); }
      const body = new Uint8Array(bytes);
      let offset = 0;
      for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
      return new Response(body, { status: res.status, headers: res.headers });
    };
    const result = await fetchIntuiGetAvailCar(query, {
      env: { INTUI_API_KEY: apiKey, INTUI_LIVE_ENABLED: "true" },
      fetchImpl: boundedFetch, timeoutMs: 12_000,
      normalization: { searchRef: "managed-fixed-intui-check", retrievedAt: now.toISOString(),
        passengers: input.pax, luggage: input.bags },
    });
    if (result.status === "ok") {
      const pricesMinor = result.offers.filter(o => o.providerId === "intui" && o.source === "live" &&
        !o.actionable && o.price.quotedPrice.currency === query.currency)
        .map(o => o.price.quotedPrice.minor).sort((a,b) => a-b);
      return response(200, { ...context, status: pricesMinor.length ? "ok" : "no_verified_offers",
        offerCount: pricesMinor.length, pricesMinor, omittedCount: result.omittedCount,
        actionableOfferCount: 0, trackingVerified: false });
    }
    if (result.status === "unverified_price_contract" && result.data.status === "unverified_price_contract") {
      const records = result.data.diagnostics;
      return response(200, { ...context, status: "no_verified_offers",
        candidateCount: result.data.omittedCount, diagnosticCount: records.length,
        numericPriceCount: records.filter(r => r.requestedCurrencyPriceType === "number").length,
        capacityMatchCount: records.filter(r => r.maxPassengers >= input.pax && r.maxLuggage >= input.bags).length,
        privateCapacityPriceCount: records.filter(r => r.vehicleType === "private" &&
          r.maxPassengers >= input.pax && r.maxLuggage >= input.bags && r.requestedCurrencyPriceType === "number").length,
        offerCount: 0, actionableOfferCount: 0, trackingVerified: false });
    }
    return response(200, { ...context, status: deadline.aborted ? "timeout" : result.status,
      ...("httpStatus" in result ? { httpStatus: result.httpStatus } : {}),
      ...("retryAfterSeconds" in result ? { retryAfterSeconds: result.retryAfterSeconds } : {}) });
  } catch { return response(200, { ...context, status: "unexpected_failure" }); }
}
