type Bridge = {
  probe(now: number): "allowed" | "limited" | "unavailable";
  publicBudget(client: string, action: "places" | "quote", now: number): boolean;
  previewBudget(action: "login" | "search" | "autocomplete", session: string | undefined, now: number): boolean;
};

// No Node-only import in the shared bundle. Only the managed launcher installs
// this bridge. Any missing bridge, storage failure or invalid result denies.
function bridge(): Bridge | undefined {
  return (globalThis as unknown as Record<symbol, Bridge | undefined>)[Symbol.for("arf.managed-budget.v1")];
}
export function consumeManagedPublicBudget(client: string, action: "places" | "quote", now: number): boolean {
  try { return bridge()?.publicBudget(client, action, now) === true; }
  catch { return false; }
}
export function consumeManagedPreviewBudget(action: "login" | "search" | "autocomplete", session: string | undefined, now: number): boolean {
  try { return bridge()?.previewBudget(action, session, now) === true; }
  catch { return false; }
}

export function probeManagedBudget(now: number): "allowed" | "limited" | "unavailable" {
  try {
    const result = bridge()?.probe(now);
    return result === "allowed" || result === "limited" ? result : "unavailable";
  } catch { return "unavailable"; }
}
