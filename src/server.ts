import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { isManagedHosting } from "./search/managed-hosting-policy.server";
import { getTransferProductionQuoteCheck, GETTRANSFER_PRODUCTION_CHECK } from "./search/gettransfer-production-quote-check.server";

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

// Independent of provider flags. All application responses on the managed
// staging runtime remain non-indexable and uncacheable. Nitro serves static
// immutable assets separately; do not overwrite their asset cache policy.
function managedResponse(response: Response): Response {
  if (!isManagedHosting()) return response;
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("Cache-Control", "no-store, private");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  return new Response(response.body, {
    status: response.status, statusText: response.statusText, headers,
  });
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
          pathname === "/__arf-quote-check/gettransfer-sandbox") {
        return managedResponse(new Response("Not found", {
          status: 404, headers: { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow" },
        }));
      }
      if (pathname === GETTRANSFER_PRODUCTION_CHECK) return managedResponse(await getTransferProductionQuoteCheck(request));
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return managedResponse(await normalizeCatastrophicSsrResponse(response));
    } catch (error) {
      console.error(error);
      return managedResponse(new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      }));
    }
  },
};
