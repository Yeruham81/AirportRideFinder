import { isManagedHosting } from "./managed-hosting-policy.server";

// Independent transport readiness for authenticated diagnostics.
export function managedGeocodingReady(): boolean {
  const key = process.env["GEOAPIFY_API_KEY"]?.trim();
  return isManagedHosting() && process.env["ARF_GEOAPIFY_ENABLED"] === "true" &&
    !!key && /^[A-Za-z0-9_-]{16,128}$/.test(key);
}
export function globalLocationPreviewEnabled(): boolean {
  return managedGeocodingReady() &&
    process.env["PUBLIC_TRANSFER_SEARCH_ENABLED"] === "true" &&
    process.env["ARF_GLOBAL_LOCATION_UI_ENABLED"] === "true";
}
export function globalLocationQuotesEnabled(): boolean {
  return globalLocationPreviewEnabled() && process.env["ARF_GLOBAL_LOCATION_QUOTES_ENABLED"] === "true";
}
