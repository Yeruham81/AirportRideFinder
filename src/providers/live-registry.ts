/** Browser orchestration: Transferise secrets stay behind RPC; Alps quotes go direct per visitor IP. */
import type { ProviderAdapter } from "./adapter";
import type {
  LiveLocation,
  LiveOffer,
  LiveProviderId,
  LiveProviderResult,
  LiveSearchRequest,
} from "@/domain/live";
import { LIVE_PROVIDERS, livePassengerCount } from "@/domain/live";
import { mapVehicleLabel } from "@/domain/vehicle-taxonomy";
import { fetchAlpsPublicQuote } from "./alps2alps/public-quote";
import {
  TRANSFERISE_QUOTE_MAX_AGE_MS,
  safeTransferiseProductionLink,
} from "./transferise/production";
import type { TransferiseSelectedSearchInput } from "./transferise/locations";
import type { TransferisePreviewOffer } from "./transferise/preview";

export interface LiveRegistryOptions {
  transferise: (input: TransferiseSelectedSearchInput) => Promise<
    | {
        kind: "ok";
        offers: TransferisePreviewOffer[];
        bookingUrl: string | null;
        retrievedAt: string;
      }
    | { kind: "error"; code: string }
  >;
}

export type LiveAdapter = ProviderAdapter<LiveLocation, LiveSearchRequest, LiveProviderResult>;
export function getLiveAdapters(
  providers: readonly LiveProviderId[],
  options: LiveRegistryOptions,
): LiveAdapter[] {
  return providers.map((providerId) => ({
    provider: LIVE_PROVIDERS.find((p) => p.id === providerId)!,
    mapLocation: (place) => place.refs[providerId]?.id ?? null,
    async search(request): Promise<LiveProviderResult> {
      const from = request.from.refs[providerId],
        to = request.to.refs[providerId];
      const result = (status: LiveProviderResult["status"], code?: string): LiveProviderResult => ({
        providerId,
        status,
        offers: [],
        ...(code ? { code } : {}),
      });
      if (!from || !to) return result("unsupported", "locations");
      if (providerId === "transferise") {
        if (request.skiBags || request.childSeats || request.boosters)
          return result("unsupported", "extras");
        const response = await options.transferise({
          from,
          to,
          date: request.date,
          time: request.time,
          passengers: livePassengerCount(request),
          currency: request.currency,
          pickupTimeZone: request.timeZone,
        });
        if (response.kind !== "ok")
          return result(response.code === "timeout" ? "timeout" : "error", response.code);
        const eligible = response.offers.filter(
          (offer) =>
            request.luggage === 0 ||
            (offer.maxLuggage !== null && offer.maxLuggage >= request.luggage),
        );
        if (!eligible.length) return result("no_offers");
        const bookingUrl = safeTransferiseProductionLink(response.bookingUrl);
        if (!bookingUrl) return result("error", "booking_link_unavailable");
        const quotedAt = Date.parse(response.retrievedAt);
        if (!Number.isFinite(quotedAt)) return result("error", "unavailable");
        const offers: LiveOffer[] = eligible.map((offer) => ({
          id: `transferise:${offer.id}`,
          providerId,
          vehicleLabel: offer.name,
          category: mapVehicleLabel(providerId, offer.name),
          price: offer.price,
          maxPassengers: offer.maxPassengers,
          maxLuggage: offer.maxLuggage,
          confirmedBags: request.luggage,
          bagMode: null,
          quotedAt,
          expiresAt: quotedAt + TRANSFERISE_QUOTE_MAX_AGE_MS,
          bookingUrl,
          bookingScope: "route",
        }));
        return { providerId, status: offers.length ? "ok" : "no_offers", offers };
      }
      if (request.luggage > 8 || request.skiBags > 8) return result("unsupported", "extras");
      const response = await fetchAlpsPublicQuote({
        from: from.id,
        to: to.id,
        date: request.date,
        time: request.time,
        passengers: request.adults,
        children: request.children,
        infants: request.infants,
        childSeats: request.childSeats,
        boosters: request.boosters,
        luggage: request.luggage,
        skiBags: request.skiBags,
        currency: request.currency,
      });
      if (response.status !== "ok")
        return result(
          response.status === "no_offers" || response.status === "route_unavailable"
            ? "no_offers"
            : response.status === "ski_unavailable"
              ? "unsupported"
              : response.status === "timeout"
                ? "timeout"
                : "error",
          response.status,
        );
      const offers: LiveOffer[] = response.offers
        .filter(
          (offer) =>
            offer.actionable &&
            offer.bookingUrl !== null &&
            (offer.maxPassengers === null || offer.maxPassengers >= livePassengerCount(request)) &&
            (response.bagMode === "winter" ||
              offer.maxLuggage === null ||
              offer.maxLuggage >= request.luggage),
        )
        .map((offer) => ({
          id: `alps2alps:${offer.id}`,
          providerId,
          vehicleLabel: offer.vehicleLabel,
          category: mapVehicleLabel(providerId, offer.vehicleLabel),
          price: offer.price,
          maxPassengers: offer.maxPassengers,
          // Winter max_luggage is suitcase metadata, not the combined bag capacity.
          maxLuggage: response.bagMode === "winter" ? null : offer.maxLuggage,
          confirmedBags: request.luggage,
          quotedAt: offer.quotedAt,
          expiresAt: offer.expiresAt,
          bookingUrl: offer.bookingUrl!,
          bookingScope: "vehicle",
          bagMode: response.bagMode,
        }));
      return offers.length
        ? { providerId, status: "ok", offers }
        : result("error", "booking_link_unavailable");
    },
  }));
}
