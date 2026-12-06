import { validIntuiPartnerUrl } from "@/providers/intui/partner-url";
import { INTUI_COMPARISON_MAX_AGE_MS } from "@/providers/intui/comparison-offers";
import type { NormalizedTransferOffer } from "@/domain/types";
import { ALPS_QUOTE_MAX_AGE_MS, isAlpsBookingUrl } from "@/providers/alps2alps/booking-link";

import {
  safeTransferiseProductionLink,
  TRANSFERISE_QUOTE_MAX_AGE_MS,
} from "@/providers/transferise/production";

export interface TransferiseReferralOffer {
  source: "transferise_live";
  providerId: "transferise";
  actionable: boolean;
  bookingUrl: string | null;
  quotedAt: number;
}

export interface IntuiReferralOffer {
  source:"intui_live";
  providerId:"intui";
  actionable:boolean;
  bookingUrl:string|null;
  quotedAt:number;
  expiresAt:number;
}
export interface LiveReferralOffer {
  source: "public_live";
  providerId: "alps2alps";
  actionable: boolean;
  bookingUrl: string | null;
  quotedAt: number;
  expiresAt: number;
}

/**
 * Provider-independent booking-link resolution. Each provider may later use
 * temporary URLs, quote ids, signed links or affiliate parameters; the final
 * strategy is provider-specific. Mock offers never produce a real URL.
 */
export type BookingLinkResolution =
  | { kind: "demo"; providerId: string; message: string }
  | { kind: "url"; url: string; expiresAt: string | null }
  | { kind: "unavailable"; reason: string };

export async function resolveBookingLink(
  offer: NormalizedTransferOffer | LiveReferralOffer | TransferiseReferralOffer | IntuiReferralOffer,
): Promise<BookingLinkResolution> {
  if(offer.source==="intui_live"){
    const url=validIntuiPartnerUrl(offer.bookingUrl),now=Date.now();
    if(!offer.actionable||!url||!Number.isFinite(offer.quotedAt)||!Number.isFinite(offer.expiresAt)||
       offer.quotedAt>now||offer.expiresAt<=now||offer.expiresAt-offer.quotedAt>INTUI_COMPARISON_MAX_AGE_MS)
      return {kind:"unavailable",reason:"Refresh prices to continue to Intui."};
    return {kind:"url",url,expiresAt:new Date(offer.expiresAt).toISOString()};
  }
  if (offer.source === "transferise_live") {
    const url = safeTransferiseProductionLink(offer.bookingUrl);
    if (!offer.actionable || !url)
      return { kind: "unavailable", reason: "No verified Transferise partner link was returned." };
    const now = Date.now();
    if (
      !Number.isFinite(offer.quotedAt) ||
      offer.quotedAt > now ||
      now - offer.quotedAt >= TRANSFERISE_QUOTE_MAX_AGE_MS
    )
      return { kind: "unavailable", reason: "Refresh prices to continue to Transferise." };
    return {
      kind: "url",
      url,
      expiresAt: new Date(offer.quotedAt + TRANSFERISE_QUOTE_MAX_AGE_MS).toISOString(),
    };
  }
  if (offer.source === "public_live") {
    if (!offer.actionable || !isAlpsBookingUrl(offer.bookingUrl))
      return { kind: "unavailable", reason: "Supplier booking link unavailable." };
    const now = Date.now();
    if (
      !Number.isFinite(offer.quotedAt) ||
      !Number.isFinite(offer.expiresAt) ||
      offer.quotedAt > now ||
      offer.expiresAt <= now ||
      offer.expiresAt - offer.quotedAt > ALPS_QUOTE_MAX_AGE_MS
    )
      return { kind: "unavailable", reason: "Refresh prices to continue booking." };
    return {
      kind: "url",
      url: offer.bookingUrl,
      expiresAt: new Date(offer.expiresAt).toISOString(),
    };
  }
  if (offer.source === "mock" || !offer.actionable) {
    return {
      kind: "demo",
      providerId: offer.providerId,
      message:
        "In the live version, this button will take you to the provider's own website to review the price and complete your booking there.",
    };
  }
  return { kind: "unavailable", reason: "Live redirects are not enabled in this preview." };
}
