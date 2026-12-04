// Node-only bridge installed before Nitro starts. The ordinary build never
// imports node:sqlite. Open lazily, never create a fallback in memory.
import { createHmac } from "node:crypto";
import { openBudgetStore, publicBudgetRules, previewBudgetRules } from "./managed-budget-store.mjs";

export const BUDGET_BRIDGE = Symbol.for("arf.managed-budget.v1");

export function createManagedBudgetBridge(directory, secret) {
  let store;
  const validSecret = typeof secret === "string" && /^[a-f0-9]{64}$/.test(secret);
  const reserve = (rules, now) => {
    if (!validSecret || !directory || !rules.length) return "unavailable";
    try {
      store ??= openBudgetStore(directory);
      return store.consume(rules, now);
    } catch {
      return "unavailable";
    }
  };
  const consume = (rules, now) => reserve(rules, now) === "allowed";
  return Object.freeze({
    // Fixed isolated synthetic bucket; cannot change supplier quotas.
    probe(now) {
      return reserve([{ key: "probe:global", max: 3, cost: 1, windowMs: 300000 }], now);
    },
    publicBudget(client, action, now) {
      return consume(publicBudgetRules(client, action), now);
    },
    previewBudget(action, session, now) {
      if (!validSecret) return false;
      if (action === "login") return consume(previewBudgetRules(action), now);
      // Callers must verify the session signature and expiry before this step.
      if (typeof session !== "string" || !/^\d{10}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(session)) return false;
      const digest = createHmac("sha256", secret).update("arf:preview:v1:" + session).digest("hex");
      return consume(previewBudgetRules(action, digest), now);
    },
    close() {
      if (store) { store.close(); store = undefined; }
    },
  });
}
