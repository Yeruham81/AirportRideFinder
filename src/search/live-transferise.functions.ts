/** Public read-only quote gateway. Booking and payment remain on the provider website. */
import { createServerFn } from "@tanstack/react-start";
import { isManagedHosting, providerAccessPermitted } from "./managed-hosting-policy.server";
import { getRequest, getRequestHeader, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { isTransferiseProductionKey } from "@/providers/transferise/production";
import {
  TRANSFERISE_PLACE_ID,
  validTransferiseSelectedSearch,
} from "@/providers/transferise/locations";
import {
  searchTransferisePlacesProduction,
  searchTransferiseSelectedProduction,
} from "@/providers/transferise/production-client.server";
import { allowedPublicOrigin, consumePublicSearchBudget } from "./public-search-security.server";
import { clientBudgetKey } from "./client-identity.server";
import type { LiveSearchAvailability, LiveProviderId } from "@/domain/live";
import { intuiComparisonEnabled } from "./intui-public-policy.server";
import { getTransferStartingPricesEnabled } from "./gettransfer-public-policy.server";
import { globalLocationPreviewEnabled, globalLocationQuotesEnabled } from "./global-location-policy.server";

function headers() {
  setResponseHeader("Cache-Control", "no-store, private");
}
// Explicit operator opt-in for Transferise only. Do not weaken the common
// providerAccessPermitted gate used by the private previews and other providers.
const managedTransferiseEnabled = () =>
  isManagedHosting() &&
  process.env["ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED"] === "true" &&
  process.env["TRANSFERISE_PUBLIC_ENABLED"] === "true";
const publicSearchEnabled = () => process.env["PUBLIC_TRANSFER_SEARCH_ENABLED"] === "true";
const transferiseEnabled = () =>
  publicSearchEnabled() && (providerAccessPermitted() || managedTransferiseEnabled());
// The keyless Alps public API is called directly by the visitor's browser.
// It never passes through our credentialed server RPC or SQLite quotas.
const alpsEnabled = () =>
  publicSearchEnabled() &&
  (isManagedHosting()
    ? process.env["ARF_MANAGED_ALPS_PUBLIC_ENABLED"] === "true" &&
      process.env["ALPS2ALPS_PUBLIC_ENABLED"] === "true"
    : process.env["ALPS2ALPS_PUBLIC_ENABLED"] !== "false");
// Production ingress cannot authenticate visitor IP. Use one shared, fixed
// quota identity, never a user-controlled header. Existing SQLite global
// and per-identity buckets now cap all managed users together (6 quotes /
// 24 places per minute). This is a shared quota, not a client identity.
const MANAGED_SHARED_BUDGET = "0".repeat(64);
const transferiseReady = () =>
  process.env["TRANSFERISE_PUBLIC_ENABLED"] !== "false" &&
  isTransferiseProductionKey(process.env["TRANSFERISE_PRODUCTION_API_KEY"]?.trim());
const providerKey = () => process.env["TRANSFERISE_PRODUCTION_API_KEY"];
let lastProviderLimitWarning = -Infinity;
function warnProviderLimit() {
  if (!isManagedHosting() || Date.now() - lastProviderLimitWarning < 60000) return;
  lastProviderLimitWarning = Date.now();
  console.warn("[ARF Transferise] upstream_rate_limited");
}
async function guard(action: "places" | "quote") {
  headers();
  if (!transferiseEnabled() || !transferiseReady()) return "unavailable";
  if (isManagedHosting()) {
    // Origin/host checks reduce accidental cross-site use, not authentication.
    // Direct-origin requests still share exactly the same durable quota.
    if (getRequestHeader("origin") !== "https://www.airportridefinder.com" ||
        new URL(getRequest().url).hostname !== "www.airportridefinder.com") return "forbidden";
    return consumePublicSearchBudget(MANAGED_SHARED_BUDGET, action) ? null : "rate_limited";
  }
  if (!allowedPublicOrigin(getRequestHeader("origin"), process.env["NODE_ENV"] === "development"))
    return "forbidden";
  const client = await clientBudgetKey(getRequest());
  if (!client) return "forbidden";
  return consumePublicSearchBudget(client, action) ? null : "rate_limited";
}

export const getLiveSearchAvailability = createServerFn({ method: "POST" }).handler(
  async (): Promise<LiveSearchAvailability> => {
    headers();
    const providers: LiveProviderId[] = [];
    if (transferiseEnabled() && transferiseReady()) providers.push("transferise");
    if (alpsEnabled()) providers.push("alps2alps");
    return { enabled: providers.length > 0 || intuiComparisonEnabled() || getTransferStartingPricesEnabled(), providers, ...(globalLocationPreviewEnabled() ? { globalLocationPreview: true } : {}), ...(globalLocationQuotesEnabled() ? { globalLocationQuotes: true } : {}), ...(getTransferStartingPricesEnabled() ? { getTransferStartingPrices: true } : {}), ...(intuiComparisonEnabled() ? { intuiComparison: true } : {}) };
  },
);

export const getLiveTransferisePlaces = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ query: z.string().trim().min(2).max(100) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const denied = await guard("places");
    if (denied) return { kind: "error" as const, code: denied };
    const result = await searchTransferisePlacesProduction(data.query, {
      key: providerKey(),
      timeoutMs: 8_000,
    });
    if (result.kind === "error" && result.code === "rate_limited") warnProviderLimit();
    // Public callers receive only sanitized status codes and verified location records.
    return result.kind === "ok"
      ? result
      : {
          kind: "error" as const,
          code: result.code === "rate_limited" ? "rate_limited" : "unavailable",
        };
  });

const place = z
  .object({
    id: z.string().max(110).regex(TRANSFERISE_PLACE_ID),
    query: z.string().trim().min(2).max(100),
  })
  .strict();
export const searchLiveTransferise = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        from: place,
        to: place,
        date: z.string().max(32),
        time: z.string().max(32),
        passengers: z.number().int().min(1).max(16),
        currency: z.enum(["EUR", "GBP", "USD"]),
        pickupTimeZone: z.string().max(80),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const denied = await guard("quote");
    if (denied) return { kind: "error" as const, code: denied };
    if (!validTransferiseSelectedSearch(data)) return { kind: "error" as const, code: "invalid" };
    const result = await searchTransferiseSelectedProduction(data, { key: providerKey() });
    if (result.kind !== "ok") {
      if (result.code === "rate_limited") warnProviderLimit();
      return {
        kind: "error" as const,
        code:
          result.code === "rate_limited"
            ? "rate_limited"
            : result.code === "selection_unavailable"
              ? "selection_unavailable"
              : result.code === "timeout"
                ? "timeout"
                : "unavailable",
      };
    }
    return result;
  });
