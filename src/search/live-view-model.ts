import type { StartingPrice } from "@/providers/gettransfer/starting-prices";
import { moneyFromDecimal } from "@/domain/money";
import {
  livePassengerCount,
  type LiveOffer,
  type LiveSearchResponse,
  type ComparisonProviderId,
} from "@/domain/live";
import { CATEGORY_ORDER, CATEGORY_LABEL } from "@/domain/vehicle-taxonomy";
import type { LiveSearchParams } from "./live-validation";

export type FilterProviderId=ComparisonProviderId|"gettransfer";
export type ComparisonRow={kind:"quote";id:string;price:LiveOffer["price"];offer:LiveOffer}|{kind:"starting";id:string;price:StartingPrice["price"];offer:StartingPrice};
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
    provider: ["transferise", "alps2alps", "intui", "gettransfer"].includes(params.provider ?? "")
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
  const starting=response.startingPrices?.status==="ok"?response.startingPrices.offers.filter(o=>o.price.currency===response.request.currency&&Number.isSafeInteger(o.price.minor)&&o.price.minor>0&&CATEGORY_ORDER.includes(o.category)):[];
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
  const startingFiltered=starting.filter(o=>!priceError&&filters.minPassengers===0&&filters.minBags===0&&
    (filters.category==="all"||filters.category===o.category)&&
    (filters.provider==="all"||filters.provider==="gettransfer")&&
    (min===null||o.price.minor>=min)&&(max===null||o.price.minor<=max));
  const sections = CATEGORY_ORDER.flatMap((category) => {
    const grouped = ordered.filter((o) => o.category === category);
    const provisional=startingFiltered.filter(o=>o.category===category);
    const rows:ComparisonRow[]=[...grouped.map(offer=>({kind:"quote" as const,id:offer.id,price:offer.price,offer})),
      ...provisional.map(offer=>({kind:"starting" as const,id:"gettransfer:"+offer.type,price:offer.price,offer}))];
    rows.sort((a,b)=>(a.price.minor-b.price.minor)*(filters.sort==="price_desc"?-1:1)||a.id.localeCompare(b.id));
    return rows.length
      ? [
          {
            category,
            label: category === "unclassified" ? "Other vehicle types" : CATEGORY_LABEL[category],
            offers: grouped,
            startingCount:provisional.length,
            rows,
          },
        ]
      : [];
  });
  const failed = response.results.filter((r) => r.status === "error" || r.status === "timeout");
  const gtFailed=response.startingPrices?.status==="error"||response.startingPrices?.status==="timeout"||response.startingPrices?.status==="rate_limited";
  const failedCount=failed.length+Number(gtFailed);
  const providerCount=response.results.length+Number(!!response.startingPrices&&response.startingPrices.status!=="disabled");
  return {
    request: response.request,
    filters,
    sections,
    offers: ordered,
    total: offers.length,
    count: filtered.length,
    startingCount:startingFiltered.length,
    startingTotal:starting.length,
    categories: CATEGORY_ORDER.flatMap((value) => {
      const count = offers.filter((o) => o.category === value).length;
      const startingCount=starting.filter(o=>o.category===value).length;
      return count||startingCount
        ? [
            {
              value,
              label: value === "unclassified" ? "Other vehicle types" : CATEGORY_LABEL[value],
              count,
              startingCount,
            },
          ]
        : [];
    }),
    providers: [...new Set<FilterProviderId>([...offers.map(o=>o.providerId),...(starting.length?["gettransfer" as const]:[])])],
    results: response.results,
    startingPrices:response.startingPrices,
    failed,
    partial: failedCount > 0 && failedCount < providerCount,
    priceError,
    allFailed: providerCount > 0 && failedCount === providerCount,
    empty: offers.length+starting.length === 0 ? "no_offers" : filtered.length+startingFiltered.length === 0 ? "filters" : null,
  };
}
export type LiveViewModel = ReturnType<typeof buildLiveViewModel>;
