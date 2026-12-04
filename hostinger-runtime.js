import { BUDGET_BRIDGE, createManagedBudgetBridge } from "./scripts/managed-budget-runtime.mjs";

// Evaluated synchronously before Nitro by the managed launcher.
// A misconfigured environment cannot disable staging isolation.
process.env.ARF_MANAGED_NODE = "true";

// Private path and secret are server-only runtime settings. Neither is needed
// to render staging pages. Missing configuration denies all budget requests.
const bridge = createManagedBudgetBridge(process.env.ARF_BUDGET_DIRECTORY, process.env.ARF_CLIENT_ID_SECRET);
Object.defineProperty(globalThis, BUDGET_BRIDGE, { value: bridge, writable: false, configurable: false });
