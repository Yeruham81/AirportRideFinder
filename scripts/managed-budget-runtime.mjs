// Node-only bridge installed before Nitro starts. The ordinary build never
// imports node:sqlite. Open lazily, never create a fallback in memory.
import { createHmac } from "node:crypto";
import { openBudgetStore, publicBudgetRules, previewBudgetRules, geocodeBudgetRules, geocodeLookupBudgetRules, getTransferBudgetRules, intuiBudgetRules } from "./managed-budget-store.mjs";

export const BUDGET_BRIDGE = Symbol.for("arf.managed-budget.v1");

export function createManagedBudgetBridge(directory, secret) {
  let store;
  const lastLog = new Map();
  const report = (reason) => {
    const now = Date.now();
    if (now - (lastLog.get(reason) ?? -Infinity) < 60000) return;
    lastLog.set(reason, now);
    console.warn("[ARF budget] " + reason);
  };
  const validSecret = typeof secret === "string" && /^[a-f0-9]{64}$/.test(secret);
  const reserve = (rules, now) => {
    if (!validSecret) { report("invalid_secret"); return "unavailable"; }
    if (!directory) { report("missing_directory"); return "unavailable"; }
    if (!rules.length) { report("invalid_rules"); return "unavailable"; }
    try {
      store ??= openBudgetStore(directory);
    } catch (error) {
      // Only fixed internal classifications; never log filesystem paths or error text.
      const reason = error?.arfBudgetReason;
      report(["directory_not_absolute","directory_missing","directory_symlink","directory_location","directory_permissions","database_permissions","database_open","database_setup"].includes(reason) ? reason : "storage_open_failed");
      return "unavailable";
    }
    const result = store.consume(rules, now);
    if (result === "unavailable") report("transaction_unavailable");
    if (result === "limited") report("quota_exhausted");
    return result;
  };
  const consume = (rules, now) => reserve(rules, now) === "allowed";
  return Object.freeze({
    publicBudget(client, action, now) {
      return consume(publicBudgetRules(client, action), now);
    },
    intuiBudget(now) { return consume(intuiBudgetRules(),now); },
    getTransferBudget(now) { return consume(getTransferBudgetRules(),now); },
    geocodeLookupBudget(now) {
      return consume(geocodeLookupBudgetRules(), now);
    },
    geocodeBudget(now) {
      return consume(geocodeBudgetRules(), now);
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
