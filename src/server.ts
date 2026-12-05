import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { isManagedHosting } from "./search/managed-hosting-policy.server";
import { managedCanonicalLocation } from "./lib/managed-canonical";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Enforce the directives that do not require inline hydration changes.
// Browser-side Alps requests and external booking navigation remain supported.
// A stricter script/style policy is observed locally before nonce/hash work.
const MANAGED_CSP = [
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "connect-src 'self' https://booking.alps2alps.com",
].join("; ");
const MANAGED_CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self' https://booking.alps2alps.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");
const MANAGED_PERMISSIONS_POLICY = "camera=(), microphone=(), geolocation=(), payment=(), usb=()";

// Explicit SEO release is separate from provider access. Only canonical
// successful landing HTML may be indexed. Keep dynamic responses uncacheable.
function managedResponse(request: Request, response: Response): Response {
  if (!isManagedHosting()) return response;
  const headers = new Headers(response.headers);
  const url = new URL(request.url);
  const indexable = process.env["ARF_INDEXING_ENABLED"] === "true" &&
    process.env["PUBLIC_TRANSFER_SEARCH_ENABLED"] === "true" &&
    url.hostname === "www.airportridefinder.com" && url.pathname === "/" &&
    (request.method === "GET" || request.method === "HEAD") &&
    response.status === 200 &&
    /^text\/html(?:;|$)/i.test(headers.get("content-type") ?? "");
  // Preserve route-level robots meta (noindex if no public provider is ready).
  // A released apex homepage is a redirect, not an indexable document.
  const canonicalHomeRedirect = process.env["ARF_INDEXING_ENABLED"] === "true" &&
    process.env["PUBLIC_TRANSFER_SEARCH_ENABLED"] === "true" &&
    url.hostname === "airportridefinder.com" && url.pathname === "/" &&
    (request.method === "GET" || request.method === "HEAD") &&
    response.status === 308 &&
    headers.get("Location") === managedCanonicalLocation(request, true);
  if (canonicalHomeRedirect) headers.delete("X-Robots-Tag");
  else if (!indexable) headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Cache-Control", "no-store, private");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", MANAGED_PERMISSIONS_POLICY);
  // Analytics is allowed only on the canonical public pages. No advertising endpoints.
  const analyticsPage = url.hostname === "www.airportridefinder.com" &&
    (url.pathname === "/" || url.pathname === "/search") &&
    (request.method === "GET" || request.method === "HEAD") &&
    response.status === 200 && /^text\/html(?:;|$)/i.test(headers.get("content-type") ?? "");
  const analyticsConnect = " https://www.googletagmanager.com https://*.google-analytics.com https://*.google.com";
  headers.set("Content-Security-Policy", analyticsPage ? MANAGED_CSP + analyticsConnect : MANAGED_CSP);
  headers.set("Content-Security-Policy-Report-Only", analyticsPage
    ? MANAGED_CSP_REPORT_ONLY.replace("script-src 'self'", "script-src 'self' https://www.googletagmanager.com")
      .replace("img-src 'self' data: blob:", "img-src 'self' data: blob: https://www.googletagmanager.com https://*.google-analytics.com")
      .replace("connect-src 'self' https://booking.alps2alps.com", "connect-src 'self' https://booking.alps2alps.com" + analyticsConnect)
    : MANAGED_CSP_REPORT_ONLY);
  // Pilot HSTS on the two verified public TLS hostnames only. The browser
  // processes this header only over authenticated HTTPS; it ignores it on
  // HTTP. Do not infer the TLS scheme from client-supplied proxy headers.
  // Short lifetime preserves a bounded rollback window; no subdomain/preload.
  const hostname = new URL(request.url).hostname;
  if (hostname === "airportridefinder.com" || hostname === "www.airportridefinder.com") {
    headers.set("Strict-Transport-Security", "max-age=300");
  }
  return new Response(response.body, {
    status: response.status, statusText: response.statusText, headers,
  });
}

// Limit RPC payload bytes before TanStack parses or deserializes them.
// Inspect a clone rather than replacing the original request: the Node runtime
// attaches trusted native socket metadata to that original request.
const MAX_MANAGED_RPC_BODY_BYTES = 64 * 1024;

function rpcBodyError(status: 400 | 413): Response {
  return new Response(status === 413 ? "Request body too large" : "Invalid request body", {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

async function checkManagedRpcBody(request: Request): Promise<Response | null> {
  const length = request.headers.get("content-length");
  if (length !== null) {
    if (!/^\d+$/.test(length)) return rpcBodyError(400);
    if (Number(length) > MAX_MANAGED_RPC_BODY_BYTES) return rpcBodyError(413);
  }
  if (!request.body) return null;
  // Content-Length is only an early rejection hint. Count actual streamed bytes
  // even when the transport omits it or uses chunked transfer encoding.
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    reader = request.clone().body!.getReader();
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return null;
      bytes += value.byteLength;
      if (bytes > MAX_MANAGED_RPC_BODY_BYTES) {
        // Cancel both branches of the tee without waiting on either branch.
        void reader.cancel().catch(() => {});
        void request.body.cancel().catch(() => {});
        return rpcBodyError(413);
      }
    }
  } catch {
    if (reader) void reader.cancel().catch(() => {});
    if (request.body && !request.body.locked) void request.body.cancel().catch(() => {});
    return rpcBodyError(400);
  } finally {
    reader?.releaseLock();
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      // Temporary diagnostics are permanently retired, even with old secrets.
      const pathname = new URL(request.url).pathname;
      if (pathname === "/__arf-ip-diagnostic" || pathname === "/__arf-budget-probe" ||
          pathname === "/__arf-supplier-readiness" ||
          pathname === "/__arf-quote-check/transferise-sandbox" ||
          pathname === "/__arf-quote-check/transferise-production" ||
          pathname === "/__arf-quote-check/alps-public" ||
          pathname === "/__arf-quote-check/alps-sandbox" ||
          pathname === "/__arf-quote-check/gettransfer-sandbox" ||
          pathname === "/__arf-quote-check/gettransfer-production" ||
          pathname === "/__arf-quote-check/intui") {
        return managedResponse(request, new Response("Not found", {
          status: 404, headers: { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow" },
        }));
      }
      if (isManagedHosting() && (pathname === "/_serverFn" || pathname.startsWith("/_serverFn/"))) {
        const rejection = await checkManagedRpcBody(request);
        if (rejection) return managedResponse(request, rejection);
      }
      // Retired routes and RPC guards above take precedence over navigation.
      const canonical = managedCanonicalLocation(request, isManagedHosting());
      if (canonical) {
        return managedResponse(request, new Response(null, { status: 308, headers: { Location: canonical } }));
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return managedResponse(request, await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return managedResponse(request, new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }));
    }
  },
};
