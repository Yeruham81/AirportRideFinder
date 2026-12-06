import type { Money } from "@/domain/money";
import type { VehicleCategory } from "@/domain/types";
import type { StartingPrice } from "@/providers/gettransfer/starting-prices";
import type { GlobalQuoteInput } from "@/providers/gettransfer/global-query";
import type { GlobalSelectionIdentity } from "./global-record.server";

export type GlobalComparisonInput=GlobalQuoteInput&{
  from:GlobalSelectionIdentity;to:GlobalSelectionIdentity;pickupTimeZone:string;
};
// A comparison quote with a verified referral, not an on-site booking.
// Exact drop-off and fees require confirmation with Intui.
export interface IntuiComparisonOffer {
  id:string;providerId:"intui";vehicleLabel:string;category:VehicleCategory;
  price:Money;maxPassengers:number;maxLuggage:number;confirmedBags:number;
  quotedAt:number;expiresAt:number;bookingUrl:string;
}
export type ComparisonProviderResult<T> =
  {status:"ok";offers:T[]} |
  {status:"disabled"|"unsupported"|"no_offers"|"error"|"timeout"|"rate_limited";offers:[]};
export interface GlobalComparisonResult {
  intui:ComparisonProviderResult<IntuiComparisonOffer>;
  gettransfer:ComparisonProviderResult<StartingPrice>;
}
