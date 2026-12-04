import { isManagedHosting } from "./managed-hosting-policy.server";
import { clientBudgetKey } from "./client-identity.server";
import { probeManagedBudget } from "./managed-budget-bridge.server";

export const BUDGET_PROBE_PATH = "/__arf-budget-probe";
function authorized(header: string | null): boolean {
  const token = process.env["ARF_BUDGET_PROBE_TOKEN"];
  // Separate, temporary 32-byte random token. Never use the HMAC key here.
  if (!token || !/^[a-f0-9]{64}$/.test(token) ||
      token === process.env["ARF_CLIENT_ID_SECRET"] ||
      !header || !/^Bearer [a-f0-9]{64}$/.test(header)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= token.charCodeAt(i) ^ header.charCodeAt(i + 7);
  return diff === 0;
}

export async function managedBudgetProbe(request: Request): Promise<Response> {
  const headers = { "Cache-Control": "no-store, private", "X-Robots-Tag": "noindex, nofollow" };
  if (!isManagedHosting() || request.method !== "POST" || !authorized(request.headers.get("authorization"))) {
    return new Response("Not found", { status: 404, headers });
  }
  const budget = probeManagedBudget(Date.now());
  let clientKeyReady = false;
  try { clientKeyReady = !!await clientBudgetKey(request); } catch { /* deny identity */ }
  // No IPs, digests, credentials, database paths or supplier traffic.
  return Response.json({ budget, clientKeyReady }, {
    status: budget === "allowed" ? 200 : budget === "limited" ? 429 : 503,
    headers,
  });
}
