/** Temporary stage 4d.2 private fixed-route Alps Public API probe. */
import { normalizeClientIp } from "./client-identity.server";
import { isManagedHosting } from "./managed-hosting-policy.server";
import { consumeManagedPreviewBudget } from "./managed-budget-bridge.server";
import { ALPS_INITIAL_FROM, ALPS_INITIAL_TO, fetchAlpsPublicQuote } from "@/providers/alps2alps/public-quote";

const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
export const ALPS_PUBLIC_CHECK = "/__arf-quote-check/alps-public";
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
export async function alpsPublicQuoteCheck(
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
  if (!managed || url.pathname !== ALPS_PUBLIC_CHECK || url.hostname !== HOST || url.port || !localPeer || !secure ||
      url.search || request.method !== "POST" || !token || !/^[a-f0-9]{64}$/.test(token) ||
      token === env["ARF_CLIENT_ID_SECRET"] || token === env["INTUI_PREVIEW_ACCESS_PASSWORD"] ||
      token === env["INTUI_PREVIEW_SESSION_SECRET"] ||
      !matchesToken(request.headers.get("authorization") ?? "", "Bearer " + token)) return response(404);
  if (!FLAGS.every(flag => env[flag] === "false")) return response(409, { status: "activation_flags_not_off" });
  // The shared durable quota covers this invocation (at most two read-only
  // GETs for seasonal discovery and the explicitly requested baggage basket).
  if (!reserve()) return response(429, { status: "budget_denied_or_unavailable" });
  const input = {
    from: ALPS_INITIAL_FROM.code, to: ALPS_INITIAL_TO.code,
    date: new Date(now.getTime() + 21 * 86_400_000).toISOString().slice(0, 10),
    time: "14:00", passengers: 2, luggage: 2, skiBags: 0, currency: "EUR" as const,
  };
  const context = { mode: "public", route: "Geneva Airport to Chamonix",
    date: input.date, time: input.time, passengers: input.passengers,
    requestedSuitcases: input.luggage, requestedSkiBags: input.skiBags, currency: input.currency };
  try {
    const result = await fetchAlpsPublicQuote(input, { fetchImpl: fetcher, timeoutMs: 12_000 });
    if (result.status !== "ok") return response(200, {
      ...context, status: result.status,
      ...("httpStatus" in result ? { httpStatus: result.httpStatus } : {}),
      ...("field" in result ? { mismatchField: result.field } : {}),
    });
    const pricesMinor = result.offers.map(offer => offer.price.minor).sort((a,b) => a-b);
    return response(200, {
      ...context, status: "ok", bagMode: result.bagMode,
      supplierNormalSuitcases: result.luggage, supplierSkiBags: result.skiBags,
      offerCount: pricesMinor.length, pricesMinor,
      verifiedBookingLinkCount: result.offers.filter(offer => offer.actionable && !!offer.bookingUrl).length,
      verifiedQuoteLink: !!result.quoteUrl, discountPercent: result.discountPercent,
    });
  } catch { return response(200, { ...context, status: "unexpected_failure" }); }
}
