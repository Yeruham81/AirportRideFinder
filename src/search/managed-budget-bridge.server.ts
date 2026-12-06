type Bridge = {
  intuiBudget?(now:number):boolean;
  getTransferBudget?(now:number):boolean;
  geocodeBudget?(now: number): boolean;
  geocodeLookupBudget?(now: number): boolean;
  publicBudget(client: string, action: "places" | "quote", now: number): boolean;
  previewBudget(action: "login" | "search" | "autocomplete", session: string | undefined, now: number): boolean;
};

// No Node-only import in the shared bundle. Only the managed launcher installs
// this bridge. Any missing bridge, storage failure or invalid result denies.
function bridge(): Bridge | undefined {
  return (globalThis as unknown as Record<symbol, Bridge | undefined>)[Symbol.for("arf.managed-budget.v1")];
}
let lastBridgeWarning = -Infinity;
function warnBridgeUnavailable() {
  if (Date.now() - lastBridgeWarning < 60000) return;
  lastBridgeWarning = Date.now();
  console.warn("[ARF budget] runtime_bridge_unavailable");
}
export function consumeManagedPublicBudget(client: string, action: "places" | "quote", now: number): boolean {
  try {
    const installed = bridge();
    if (!installed) { warnBridgeUnavailable(); return false; }
    return installed.publicBudget(client, action, now) === true;
  }
  catch { warnBridgeUnavailable(); return false; }
}
export function consumeManagedPreviewBudget(action: "login" | "search" | "autocomplete", session: string | undefined, now: number): boolean {
  try { return bridge()?.previewBudget(action, session, now) === true; }
  catch { return false; }
}


export function consumeManagedGeocodeBudget(now = Date.now()): boolean {
  try { return bridge()?.geocodeBudget?.(now) === true; }
  catch { return false; }
}

export function consumeManagedGeocodeLookupBudget(now = Date.now()): boolean {
  try { return bridge()?.geocodeLookupBudget?.(now) === true; }
  catch { return false; }
}

export function consumeManagedGetTransferBudget(now=Date.now()):boolean {
  try { return bridge()?.getTransferBudget?.(now) === true; }
  catch { return false; }
}

export function consumeManagedIntuiBudget(now=Date.now()):boolean {
  try { return bridge()?.intuiBudget?.(now) === true; }
  catch { return false; }
}
