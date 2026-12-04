/** Temporary stage 4d.3 private fixed-route Alps B2B sandbox probe. */
import { normalizeClientIp } from "./client-identity.server";
import { isManagedHosting } from "./managed-hosting-policy.server";
import { consumeManagedPreviewBudget } from "./managed-budget-bridge.server";
import { fetchAlpsSandboxQuote } from "@/providers/alps2alps/sandbox-client.server";

const HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
export const ALPS_SANDBOX_CHECK = "/__arf-quote-check/alps-sandbox";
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
export async function alpsSandboxQuoteCheck(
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
  if (!managed || url.pathname !== ALPS_SANDBOX_CHECK || url.hostname !== HOST || url.port || !localPeer || !secure ||
      url.search || request.method !== "POST" || !token || !/^[a-f0-9]{64}$/.test(token) ||
      token === env["ARF_CLIENT_ID_SECRET"] || token === env["INTUI_PREVIEW_ACCESS_PASSWORD"] ||
      token === env["INTUI_PREVIEW_SESSION_SECRET"] ||
      !matchesToken(request.headers.get("authorization") ?? "", "Bearer " + token)) return response(404);
  if (!FLAGS.every(flag => env[flag] === "false")) return response(409, { status: "activation_flags_not_off" });
  const apiKey = env["ALPS2ALPS_SANDBOX_API_KEY"]?.trim();
  const apiSecret = env["ALPS2ALPS_SANDBOX_API_SECRET"]?.trim();
  if (!apiKey || !apiSecret) return response(409, { status: "missing_secrets" });
  // At most one sandbox transfer request per authorized invocation. The
  // transport also requests a token and vehicle catalog. No booking calls.
  if (!reserve()) return response(429, { status: "budget_denied_or_unavailable" });
  const input = {
    date: new Date(now.getTime() + 21 * 86_400_000).toISOString().slice(0, 10),
    time: "14:00", passengers: 2,
  };
  const context = { mode: "sandbox", route: "Geneva Airport to Chamonix",
    ...input, currency: "EUR" };
  try {
    // Explicit private invocation only. Do not modify process.env or enable
    // any managed preview/public route. Sandbox endpoint is hard-coded.
    const result = await fetchAlpsSandboxQuote(input, {
      env: { ALPS2ALPS_SANDBOX_API_KEY: apiKey, ALPS2ALPS_SANDBOX_API_SECRET: apiSecret,
        ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "true" },
      fetchImpl: fetcher, timeoutMs: 9_000,
    });
    if (result.status !== "ok") return response(200, {
      ...context, status: result.status,
      ...("stage" in result ? { stage: result.stage } : {}),
      ...("httpStatus" in result ? { httpStatus: result.httpStatus } : {}),
    });
    const pricesMinor = result.offers.map(offer => offer.price.minor).sort((a,b) => a-b);
    return response(200, {
      ...context, status: "ok", offerCount: pricesMinor.length, pricesMinor,
      omitted: result.omitted, vehicleCatalog: result.vehicleCatalog,
      pickupTimeMatchesCount: result.offers.filter(offer => offer.pickupTime === input.date + " " + input.time + ":00").length,
      actionableOfferCount: result.offers.filter(offer => offer.actionable).length,
    });
  } catch { return response(200, { ...context, status: "unexpected_failure" }); }
}
