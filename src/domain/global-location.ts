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


// A street/district/suburb is a route reference point, not an exact address.
// Never accept an arbitrary unknown result, country/state/county or postcode.
export function quoteReferencePrecision(place: Pick<GlobalLocation,"kind"|"precision"|"resultType">): "point"|"area_reference"|null {
  if(place.precision==="point")return "point";
  if(place.precision==="area" && (place.kind==="city" || (place.kind==="area" &&
    ["street","district","suburb"].includes(place.resultType??""))))return "area_reference";
  return null;
}
