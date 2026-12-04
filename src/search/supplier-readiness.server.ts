import { normalizeClientIp } from "./client-identity.server";
import { consumeManagedPreviewBudget } from "./managed-budget-bridge.server";
import { previewSecretsReady } from "./intui-preview-security";
import { isTransferiseProductionKey } from "@/providers/transferise/production";
import { isManagedHosting } from "./managed-hosting-policy.server";

export const SUPPLIER_DIAGNOSTIC_PATH = "/__arf-supplier-readiness";
let lastRejectedLogAt = -Infinity;
const STAGING_HOST = "sleek-darkslateblue-narwhal-07.hostingersite.com";
const flags = [
  "PUBLIC_TRANSFER_SEARCH_ENABLED", "TRANSFERISE_PUBLIC_ENABLED", "ALPS2ALPS_PUBLIC_ENABLED",
  "INTUI_PREVIEW_ENABLED", "INTUI_LIVE_ENABLED", "GETTRANSFER_SANDBOX_PREVIEW_ENABLED",
  "GETTRANSFER_PRODUCTION_PREVIEW_ENABLED", "TRANSFERISE_SANDBOX_PREVIEW_ENABLED",
  "TRANSFERISE_PRODUCTION_PREVIEW_ENABLED", "ALPS2ALPS_SANDBOX_PREVIEW_ENABLED",
] as const;
// Fixed origins only. HEAD is an unauthenticated connectivity check, not an API
// authentication test, quote request or booking. Never follow redirects.
const targets = {
  transferise: "https://transferise.com/",
  gettransferProduction: "https://gettransfer.com/",
  gettransferSandbox: "https://gtrbox.org/",
  intui: "https://api.intui.travel/",
  alpsPublic: "https://booking.alps2alps.com/",
  alpsSandbox: "https://sandbox.amitours.com/",
} as const;
type Env = Record<string, string | undefined>;
const present = (s: string | undefined) => !!s?.trim();
const tokenFormat = (s: string | undefined): s is string => !!s && /^[a-f0-9]{64}$/.test(s);
const response = (status: number, payload?: object) => new Response(payload ? JSON.stringify(payload) : "Not found", {
  status, headers: {
    "Content-Type": payload ? "application/json; charset=utf-8" : "text/plain; charset=utf-8",
    "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY",
  },
});
function equalToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
export function supplierConfiguration(env: Env) {
  return {
    allFlagsOff: flags.every(k => env[k] === "false"),
    previewSecretsReady: previewSecretsReady({
      accessPassword: env["INTUI_PREVIEW_ACCESS_PASSWORD"],
      sessionSecret: env["INTUI_PREVIEW_SESSION_SECRET"],
    }),
    budgetSecretReady: tokenFormat(env["ARF_CLIENT_ID_SECRET"]),
    budgetDirectorySet: present(env["ARF_BUDGET_DIRECTORY"]),
    keys: {
      transferiseSandbox: /^tfx_test_[A-Za-z0-9_-]+$/.test(env["TRANSFERISE_SANDBOX_API_KEY"]?.trim() ?? "") &&
        (env["TRANSFERISE_SANDBOX_API_KEY"]?.trim().length ?? 0) <= 512,
      transferiseProduction: isTransferiseProductionKey(env["TRANSFERISE_PRODUCTION_API_KEY"]?.trim()),
      gettransferSandbox: present(env["GETTRANSFER_SANDBOX_TOKEN"]),
      gettransferProduction: present(env["GETTRANSFER_PRODUCTION_TOKEN"]),
      intui: present(env["INTUI_API_KEY"]),
      alpsSandbox: present(env["ALPS2ALPS_SANDBOX_API_KEY"]) && present(env["ALPS2ALPS_SANDBOX_API_SECRET"]),
      alpsPublicRequiresKey: false,
    },
  };
}
async function checkOrigin(url: string, fetcher: typeof fetch) {
  try {
    const res = await fetcher(url, { method: "HEAD", redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(6000) });
    await res.body?.cancel();
    return { reachable: true, httpStatus: res.status };
  } catch { return { reachable: false, httpStatus: null }; }
}
async function outboundIp(fetcher: typeof fetch): Promise<string | null> {
  try {
    const res = await fetcher("https://api.ipify.org/", { method: "GET", redirect: "manual", credentials: "omit", signal: AbortSignal.timeout(6000) });
    if (!res.ok || !res.body) { await res.body?.cancel(); return null; }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let body = "", bytes = 0;
    try {
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        bytes += chunk.value.byteLength;
        if (bytes > 64) return null;
        body += decoder.decode(chunk.value, { stream: true });
      }
      body += decoder.decode();
      const ip = normalizeClientIp(body);
      return ip && !ip.includes(":") ? ip : null;
    } finally { await reader.cancel().catch(() => {}); }
  } catch { return null; }
}
// The injectable arguments are for tests only. The HTTP entry supplies none.
export async function supplierReadiness(request: Request, env: Env = process.env,
  managed = isManagedHosting(), fetcher: typeof fetch = fetch,
  reserve = () => consumeManagedPreviewBudget("login", undefined, Date.now()),
): Promise<Response> {
  const url = new URL(request.url);
  const token = env["ARF_SUPPLIER_DIAGNOSTIC_TOKEN"];
  const authorization = request.headers.get("authorization") ?? "";
  const configured = tokenFormat(token);
  const distinct = configured && token !== env["ARF_CLIENT_ID_SECRET"] &&
    token !== env["INTUI_PREVIEW_ACCESS_PASSWORD"] && token !== env["INTUI_PREVIEW_SESSION_SECRET"];
  const matched = configured && equalToken(authorization, "Bearer " + token);
  // Hostinger terminates TLS before forwarding to the Node listener. The
  // staging HTTP->HTTPS redirect and X-Forwarded-Proto overwrite were verified
  // externally. Trust a single exact header only from the native loopback
  // socket, never from request.ip, Forwarded or X-Forwarded-For.
  const native = request as Request & {
    runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } };
  };
  const peer = normalizeClientIp(native.runtime?.node?.req?.socket?.remoteAddress);
  const localProxyPeer = peer === "127.0.0.1" || peer === "::1";
  const forwardedProtoHttps = request.headers.get("x-forwarded-proto") === "https";
  const secureTransport = url.protocol === "https:" ||
    (url.protocol === "http:" && localProxyPeer && forwardedProtoHttps);
  if (!managed || url.hostname !== STAGING_HOST || !secureTransport ||
      url.pathname !== SUPPLIER_DIAGNOSTIC_PATH || url.search || request.method !== "POST" ||
      !configured || !distinct || !matched) {
    // Temporary private server log, never in the response. Bounded to one
    // entry per minute per process; no raw headers, URLs, IPs or secrets.
    if (managed && url.pathname === SUPPLIER_DIAGNOSTIC_PATH && !url.search && request.method === "POST") {
      const now = Date.now();
      if (now - lastRejectedLogAt >= 60_000) {
        lastRejectedLogAt = now;
        console.warn("ARF supplier readiness rejected", JSON.stringify({
          hostnameMatches: url.hostname === STAGING_HOST,
          requestHttps: url.protocol === "https:",
          forwardedProtoHttps, localProxyPeer,
          tokenConfigured: configured,
          tokenDistinct: distinct,
          authorizationPresent: authorization.length > 0,
          authorizationMatches: matched,
        }));
      }
    }
    return response(404);
  }
  const configuration = supplierConfiguration(env);
  if (!configuration.allFlagsOff) return response(409, { configuration, status: "activation_flags_not_off" });
  // Authorized requests only; reuse the existing durable 5-per-5-minute
  // global preview-login budget while all preview routes remain disabled.
  if (!reserve()) return response(429, { status: "budget_denied_or_unavailable" });
  const [ip, connectivity] = await Promise.all([
    outboundIp(fetcher),
    Promise.all(Object.entries(targets).map(async ([name, target]) => [name, await checkOrigin(target, fetcher)] as const)),
  ]);
  return response(200, { configuration, outboundIPv4: ip, connectivity: Object.fromEntries(connectivity) });
}
