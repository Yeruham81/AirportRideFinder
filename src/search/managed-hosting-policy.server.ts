/** The Node launcher marks managed hosting at runtime, before Nitro loads.
 * Stage 3a is deliberately fail-closed: no provider access until durable
 * budgets and the trusted ingress have been implemented and verified.
 * Do not replace these gates with a user-settable readiness boolean.
 */
export function isManagedHosting(): boolean {
  return process.env["ARF_MANAGED_NODE"] === "true";
}

export function providerAccessPermitted(): boolean {
  return !isManagedHosting();
}
