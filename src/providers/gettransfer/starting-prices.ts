import type { Money } from "@/domain/money";
import { parseFormattedAmount, type RouteInfoDiagnostics } from "./route-info";
import type { VehicleCategory } from "@/domain/types";

// Separate model: cannot be passed to LiveOffer or the booking-link resolver.
export interface StartingPrice {
  type: string;
  label: string;
  category: VehicleCategory;
  price: Money;
  priceSource: "min" | "book_now";
}
const categoryMap: Record<string,{label:string;category:VehicleCategory}> = {
  economy:{label:"Economy",category:"economy_sedan"},
  comfort:{label:"Comfort",category:"comfort_sedan"},
  business:{label:"Business",category:"business_sedan"},
  premium:{label:"Premium",category:"executive"},
  limousine:{label:"Limousine",category:"unclassified"},
  suv:{label:"SUV",category:"unclassified"},
  van:{label:"Van",category:"minivan"},
  minivan:{label:"Minivan",category:"minivan"},
  minibus:{label:"Minibus",category:"minibus"},
  bus:{label:"Bus",category:"unclassified"},
  standard:{label:"Standard",category:"standard_sedan"},
  vip:{label:"VIP",category:"executive"},
  luxury:{label:"Luxury",category:"executive"},
};
export function startingPrices(data: RouteInfoDiagnostics, currency:string): StartingPrice[] {
  if (data.success !== true || data.requestedCurrency !== currency) return [];
  return data.prices.flatMap(p => {
    if (!Object.hasOwn(categoryMap,p.type)) return [];
    const type = categoryMap[p.type]!;
    const min = parseFormattedAmount(p.indicativeMin,currency)?.amount;
    const now = p.bookNow?.amount;
    const valid = (v: Money|null|undefined): v is Money => !!v && v.currency === currency && v.minor > 0;
    // Prefer the provider's explicit starting price. Even Book Now fallback
    // is displayed as From: a tracked homepage link preserves no quote.
    const price = valid(min) ? min : valid(now) ? now : null;
    return price ? [{type:p.type,...type,price,priceSource:valid(min) ? "min" as const : "book_now" as const}] : [];
  }).slice(0,24);
}
