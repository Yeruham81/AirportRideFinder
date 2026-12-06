// Independent geocoder model. A geocoder ID is not a supplier location ID.
export type GlobalLocationKind = "airport" | "hotel" | "station" | "city" | "address" | "area" | "poi" | "unknown";
export interface GlobalLocation {
  id: string;
  name: string;
  label: string;
  countryCode: string;
  country: string | null;
  city: string | null;
  coords: { lat: number; lng: number };
  timeZone: string | null;
  kind: GlobalLocationKind;
  // Never imply that a city centroid or a broad address is a verified hotel.
  precision: "point" | "area" | "unknown";
  category: string | null;
  resultType: string | null;
  source: "geoapify";
  attribution: string | null;
}
export type GlobalLocationResult =
  | { kind: "ok"; places: GlobalLocation[] }
  | { kind: "error"; code: "disabled" | "invalid" | "rate_limited" | "timeout" | "unavailable" };
