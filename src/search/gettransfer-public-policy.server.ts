import { globalLocationQuotesEnabled } from "./global-location-policy.server";
// Enable only after partner/attribution and live-route review.
export function getTransferStartingPricesEnabled(): boolean {
  return globalLocationQuotesEnabled() &&
    process.env["ARF_MANAGED_GETTRANSFER_STARTING_PRICES_ENABLED"] === "true" &&
    !!process.env["GETTRANSFER_PRODUCTION_TOKEN"]?.trim();
}
