import { globalLocationQuotesEnabled } from "./global-location-policy.server";
// Separate opt-in; private diagnostics do not imply public approval.
export function intuiComparisonEnabled():boolean {
  return globalLocationQuotesEnabled() &&
    process.env["ARF_MANAGED_INTUI_PUBLIC_ENABLED"]==="true" &&
    process.env["INTUI_LIVE_ENABLED"]==="true" &&
    !!process.env["INTUI_API_KEY"]?.trim() &&
    !!process.env["TRAVELPAYOUTS_API_TOKEN"]?.trim() &&
    /^[1-9]\d{0,11}$/.test(process.env["TRAVELPAYOUTS_MARKER"]??"");
}
