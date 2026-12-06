import { isManagedHosting } from "./managed-hosting-policy.server";

// Explicit development gate. Never enable on production before supplier mapping.
export function globalLocationPreviewEnabled(): boolean {
  const key = process.env["GEOAPIFY_API_KEY"]?.trim();
  return isManagedHosting() &&
    process.env["PUBLIC_TRANSFER_SEARCH_ENABLED"] === "true" &&
    process.env["ARF_GLOBAL_LOCATION_UI_ENABLED"] === "true" &&
    process.env["ARF_GEOAPIFY_ENABLED"] === "true" &&
    !!key && /^[A-Za-z0-9_-]{16,128}$/.test(key);
}

export function globalLocationQuotesEnabled(): boolean {
  return globalLocationPreviewEnabled() && process.env["ARF_GLOBAL_LOCATION_QUOTES_ENABLED"] === "true";
}
