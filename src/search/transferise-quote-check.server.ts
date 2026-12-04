/** Temporary stage 4d private fixed-route probe. No public search or preview activation. */
import { normalizeClientIp } from "./client-identity.server";
import { isManagedHosting } from "./managed-hosting-policy.server";
import { consumeManagedPreviewBudget } from "./managed-budget-bridge.server";
import { searchTransferiseSelectedSandbox } from "@/providers/transferise/sandbox-client.server";
import { searchTransferiseSelectedProduction } from "@/providers/transferise/production-client.server";
import { isTransferiseSandboxKey } from "@/providers/transferise/preview";
import { isTransferiseProductionKey } from "@/providers/transferise/production";

const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
export const TRANSFERISE_SANDBOX_CHECK = "/__arf-quote-check/transferise-sandbox";
export const TRANSFERISE_PRODUCTION_CHECK = "/__arf-quote-check/transferise-production";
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
export async function transferiseQuoteCheck(
  request: Request, env: Env = process.env, managed = isManagedHosting(),
  fetcher: typeof fetch = fetch,
  reserve = () => consumeManagedPreviewBudget("login", undefined, Date.now()),
  now = new Date(),
): Promise<Response> {
  const url = new URL(request.url);
  const mode = url.pathname === TRANSFERISE_SANDBOX_CHECK ? "sandbox" :
    url.pathname === TRANSFERISE_PRODUCTION_CHECK ? "production" : null;
  const native = request as Request & {
    runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } };
  };
  const peer = normalizeClientIp(native.runtime?.node?.req?.socket?.remoteAddress);
  const localPeer = peer === "127.0.0.1" || peer === "::1";
  const secure = url.protocol === "https:" ||
    (url.protocol === "http:" && request.headers.get("x-forwarded-proto") === "https");
  const token = env["ARF_QUOTE_CHECK_TOKEN"];
  if (!managed || !mode || url.hostname !== HOST || url.port || !localPeer || !secure ||
      url.search || request.method !== "POST" || !token || !/^[a-f0-9]{64}$/.test(token) ||
      token === env["ARF_CLIENT_ID_SECRET"] || token === env["INTUI_PREVIEW_ACCESS_PASSWORD"] ||
      token === env["INTUI_PREVIEW_SESSION_SECRET"] ||
      !matchesToken(request.headers.get("authorization") ?? "", "Bearer " + token)) return response(404);
  if (!FLAGS.every(flag => env[flag] === "false")) return response(409, { status: "activation_flags_not_off" });
  const key = (mode === "sandbox" ? env["TRANSFERISE_SANDBOX_API_KEY"] : env["TRANSFERISE_PRODUCTION_API_KEY"])?.trim();
  if (!(mode === "sandbox" ? isTransferiseSandboxKey(key) : isTransferiseProductionKey(key))) {
    return response(409, { status: "invalid_key", mode });
  }
  // One authorized invocation reserves one durable global slot; the existing
  // selected-quote client makes at most two place GETs and one quote GET.
  if (!reserve()) return response(429, { status: "budget_denied_or_unavailable" });
  const input = {
    from: { id: "airport:1", query: "Antalya" },
    to: { id: "hotel:811", query: "Rixos Downtown" },
    date: new Date(now.getTime() + 21 * 86_400_000).toISOString().slice(0, 10),
    time: "14:00", passengers: 2, currency: "EUR" as const,
    pickupTimeZone: "Europe/Istanbul",
  };
  const run = mode === "sandbox" ? searchTransferiseSelectedSandbox : searchTransferiseSelectedProduction;
  const context = { mode, route: "Antalya Airport to Rixos Downtown Antalya", date: input.date,
    time: input.time, passengers: input.passengers, currency: input.currency };
  try {
    const result = await run(input, { key, fetchImpl: fetcher, now, timeoutMs: 15_000 });
    if (result.kind !== "ok") return response(200, {
      ...context, status: result.code, stage: result.request?.stage ?? null,
      httpStatus: result.request?.httpStatus ?? null,
    });
    // Only bounded numeric results and a boolean for the validated referral.
    // Do not return upstream names, URLs, codes, raw bodies or credentials.
    const pricesMinor = result.offers.map(offer => offer.price.minor).sort((a,b) => a-b);
    return response(200, {
      ...context, status: pricesMinor.length ? "ok" : "no_offers",
      offerCount: pricesMinor.length, pricesMinor, verifiedBookingLink: !!result.bookingUrl,
    });
  } catch { return response(200, { ...context, status: "unexpected_failure" }); }
}
