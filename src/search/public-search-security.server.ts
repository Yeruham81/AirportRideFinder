import { isManagedHosting } from "./managed-hosting-policy.server";
import { consumeManagedPublicBudget } from "./managed-budget-bridge.server";

/** Application budgets supplement the hosting WAF; no raw IPs or credentials are logged. */
const clients = new Map<string, { count: number; until: number }>();
const cost = { places: 1, quote: 3 } as const;
export function allowedPublicOrigin(origin: string | undefined, development = false): boolean {
  if (development && /^http:\/\/(?:localhost|127\.0\.0\.1):\d{2,5}$/.test(origin ?? ""))
    return true;
  return [
    "https://www.airportridefinder.com",
    "https://airportridefinder.com",
    "https://airportridefinder.lovable.app",
    "https://id-preview--72a85b9b-2d77-4df5-afef-3b3575e400c1.lovable.app",
  ].includes(origin ?? "");
}
export function consumePublicSearchBudget(
  client: string,
  action: "places" | "quote",
  now = Date.now(),
): boolean {
  if (isManagedHosting()) return consumeManagedPublicBudget(client, action, now);
  for (const [key, value] of clients) if (value.until <= now) clients.delete(key);
  if (clients.size > 2048) return false;
  const globalKey = "provider-global",
    clientKey = `${action}:${client}`;
  const global = clients.get(globalKey) ?? { count: 0, until: now + 60_000 };
  const local = clients.get(clientKey) ?? { count: 0, until: now + 60_000 };
  // Check both counters before mutating either: rejected requests consume no quota.
  if (global.count + cost[action] > 60 || local.count >= (action === "places" ? 24 : 6))
    return false;
  clients.set(globalKey, { count: global.count + cost[action], until: global.until });
  clients.set(clientKey, { count: local.count + 1, until: local.until });
  return true;
}
export function resetPublicSearchBudgetForTests() {
  clients.clear();
}
