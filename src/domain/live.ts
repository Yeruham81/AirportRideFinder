import type { ComparisonProviderResult } from "@/search/global-comparison.types";
import type { StartingPrice } from "@/providers/gettransfer/starting-prices";
import type { Money } from "./money";
import type { TransferProvider, VehicleCategory } from "./types";

export type LiveProviderId = "transferise" | "alps2alps";
export const LIVE_PROVIDERS: readonly TransferProvider[] = [
  { id: "transferise", displayName: "Transferise", brand: "blue", isFictional: false },
  { id: "alps2alps", displayName: "Alps2Alps", brand: "nest", isFictional: false },
];
export type ComparisonProviderId=LiveProviderId|"intui";
export const liveProviderName = (id: ComparisonProviderId) =>
  id==="intui"?"Intui.travel":LIVE_PROVIDERS.find((p) => p.id === id)!.displayName;

export interface LiveLocation {
  id: string;
  name: string;
  label: string;
  kind: string;
  country: string | null;
  iata: string | null;
  timeZone: string | null;
  searchQuery: string;
  refs: Partial<Record<LiveProviderId, { id: string; query: string }>>;
  // Independent location; never a supplier reference.
  global?: { source: "ourairports" | "geoapify"; countryCode: string; coords: { lat: number; lng: number }; precision: string; city?: string | null; mode?: "autocomplete" | "forward"; countryBias?: string };
}
export interface LiveSearchRequest {
  from: LiveLocation;
  to: LiveLocation;
  date: string;
  time: string;
  timeZone: string;
  adults: number;
  children: number;
  infants: number;
  childSeats: number;
  boosters: number;
  luggage: number;
  skiBags: number;
  currency: "EUR" | "GBP" | "USD";
}
export const livePassengerCount = (request: LiveSearchRequest) =>
  request.adults + request.children + request.infants;

export interface LiveOffer {
  id: string;
  providerId: ComparisonProviderId;
  vehicleLabel: string;
  category: VehicleCategory;
  price: Money;
  maxPassengers: number | null;
  maxLuggage: number | null;
  /** Lower bound verified for this exact search, distinct from maximum capacity. */
  confirmedBags: number;
  quotedAt: number;
  expiresAt: number;
  bookingUrl: string;
  bookingScope: "route" | "vehicle";
  bagMode: "winter" | "summer" | null;
}
export interface LiveProviderResult {
  providerId: ComparisonProviderId;
  status: "ok" | "no_offers" | "unsupported" | "error" | "timeout";
  offers: LiveOffer[];
  code?: string;
}
export interface LiveSearchResponse {
  request: LiveSearchRequest;
  results: LiveProviderResult[];
  startingPrices?: ComparisonProviderResult<StartingPrice>;
}
export interface LiveSearchAvailability {
  enabled: boolean;
  providers: LiveProviderId[];
  globalLocationPreview?: boolean;
  globalLocationQuotes?: boolean;
  getTransferStartingPrices?: boolean;
  intuiComparison?: boolean;
}
