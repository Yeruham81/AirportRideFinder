import { moneyFromDecimal } from "@/domain/money";
import {
  livePassengerCount,
  type LiveOffer,
  type LiveSearchResponse,
  type ComparisonProviderId,
} from "@/domain/live";
import { CATEGORY_ORDER, CATEGORY_LABEL } from "@/domain/vehicle-taxonomy";
import type { LiveSearchParams } from "./live-validation";

export interface LiveFilters {
  category: string;
  provider: string;
  sort: "price_asc" | "price_desc";
  min: string;
  max: string;
  minPassengers: number;
  minBags: number;
}
export function parseLiveFilters(params: LiveSearchParams): LiveFilters {
  return {
    category: CATEGORY_ORDER.includes(params.cat as (typeof CATEGORY_ORDER)[number])
      ? params.cat!
      : "all",
    provider: ["transferise", "alps2alps", "intui"].includes(params.provider ?? "")
      ? params.provider!
      : "all",
    sort: params.sort === "price_desc" ? "price_desc" : "price_asc",
    min: params.min ?? "",
    max: params.max ?? "",
    minPassengers: Math.max(0, Math.min(16, params.minpax ?? 0)),
    minBags: Math.max(0, Math.min(16, params.minbags ?? 0)),
  };
}
function bound(raw: string, currency: string): number | null {
  if (!raw) return null;
  try {
    const minor = moneyFromDecimal(currency, raw).minor;
    return minor >= 0 ? minor : null;
  } catch {
    return null;
  }
}
/** One model drives filter counts, category sections, prices and provider states. */
export function buildLiveViewModel(response: LiveSearchResponse, filters: LiveFilters) {
  const offers = response.results
    .flatMap((r) => r.offers)
    .filter((o) => o.price.currency === response.request.currency);
  const min = bound(filters.min, response.request.currency),
    max = bound(filters.max, response.request.currency);
  const priceError =
    (filters.min !== "" && min === null) ||
    (filters.max !== "" && max === null) ||
    (min !== null && max !== null && min > max);
  const filtered = offers.filter(
    (o) =>
      !priceError &&
      (filters.category === "all" || o.category === filters.category) &&
      (filters.provider === "all" || o.providerId === filters.provider) &&
      (min === null || o.price.minor >= min) &&
      (max === null || o.price.minor <= max) &&
      (filters.minPassengers === 0 ||
        Math.max(o.maxPassengers ?? 0, livePassengerCount(response.request)) >=
          filters.minPassengers) &&
      Math.max(o.maxLuggage ?? 0, o.confirmedBags) >= filters.minBags,
  );
  const ordered = [...filtered].sort(
    (a, b) =>
      (a.price.minor - b.price.minor) * (filters.sort === "price_desc" ? -1 : 1) ||
      a.id.localeCompare(b.id),
  );
  const sections = CATEGORY_ORDER.flatMap((category) => {
    const grouped = ordered.filter((o) => o.category === category);
    return grouped.length
      ? [
          {
            category,
            label: category === "unclassified" ? "Other vehicle types" : CATEGORY_LABEL[category],
            offers: grouped,
          },
        ]
      : [];
  });
  const failed = response.results.filter((r) => r.status === "error" || r.status === "timeout");
  return {
    request: response.request,
    filters,
    sections,
    offers: ordered,
    total: offers.length,
    count: filtered.length,
    categories: CATEGORY_ORDER.flatMap((value) => {
      const count = offers.filter((o) => o.category === value).length;
      return count
        ? [
            {
              value,
              label: value === "unclassified" ? "Other vehicle types" : CATEGORY_LABEL[value],
              count,
            },
          ]
        : [];
    }),
    providers: [...new Set(offers.map((o) => o.providerId))] as ComparisonProviderId[],
    results: response.results,
    startingPrices:response.startingPrices,
    failed,
    partial: failed.length > 0 && failed.length < response.results.length,
    priceError,
    allFailed: response.results.length > 0 && failed.length === response.results.length,
    empty: offers.length === 0 ? "no_offers" : filtered.length === 0 ? "filters" : null,
  };
}
export type LiveViewModel = ReturnType<typeof buildLiveViewModel>;
