import { COMPARISON_QUOTE_MAX_AGE_MS } from "@/domain/quote-lifetime";
/** Pure guards for the separately approved live quote/referral preview. */
export const TRANSFERISE_PARTNER_CODE = "p4";
// Local refresh policy, not a supplier price/availability guarantee.
export const TRANSFERISE_QUOTE_MAX_AGE_MS = COMPARISON_QUOTE_MAX_AGE_MS;

export function isTransferiseProductionKey(key: string | undefined): key is string {
  return (
    typeof key === "string" &&
    key.length <= 512 &&
    /^tfx_[A-Za-z0-9_-]+$/.test(key) &&
    !key.startsWith("tfx_test_")
  );
}

/** Validate the supplier's attribution, but never add parameters or rebuild URLs. */
export function safeTransferiseProductionLink(raw: unknown): string | null {
  if (
    typeof raw !== "string" ||
    raw.length > 4096 ||
    raw.trim() !== raw ||
    [...raw].some((char) => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)
  )
    return null;
  try {
    const url = new URL(raw);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "transferise.com" ||
      url.port ||
      url.username ||
      url.password ||
      url.pathname !== "/search" ||
      url.hash ||
      url.searchParams.getAll("ref").length !== 1 ||
      url.searchParams.get("ref") !== TRANSFERISE_PARTNER_CODE ||
      [...url.searchParams.keys()].some((key) =>
        /^(?:test|sandbox|key|api_?key|x-api-key|token|access_token)$/i.test(key),
      )
    )
      return null;
    return raw;
  } catch {
    return null;
  }
}
