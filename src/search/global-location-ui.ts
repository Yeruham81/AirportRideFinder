import type { LiveLocation, LiveProviderId } from "@/domain/live";
import {quoteReferencePrecision} from "@/domain/global-location";
import type { GlobalLocation } from "@/domain/global-location";
import type { CatalogAirport } from "./airport-catalog";
import { getGlobalGeoapifySuggestions, getLocalAirportSuggestions } from "./global-location.functions";
import { searchLiveLocations, type LiveLocationSuggestions } from "./live-locations";

export function airportPreview(place: CatalogAirport, query: string): LiveLocation {
  return {
    id: place.id, name: place.name,
    label: [place.name + " (" + place.iata + ")", place.city, place.countryCode.toUpperCase()].filter(Boolean).join(", "),
    kind: "airport", country: place.countryCode.toUpperCase(), iata: place.iata,
    timeZone: null, searchQuery: query, refs: {},
    global: { source: place.source, countryCode: place.countryCode, coords: place.coords, precision: place.precision, city: place.city },
  };
}
export function geoapifyPreview(place: GlobalLocation, query: string, mode: "autocomplete" | "forward" = "autocomplete", countryBias?: string): LiveLocation {
  return {
    id: place.id, name: place.name, label: place.label, kind: place.kind,
    country: place.country ?? place.countryCode.toUpperCase(), iata: null,
    timeZone: place.timeZone, searchQuery: query, refs: {},
    global: { source: place.source, countryCode: place.countryCode, coords: place.coords, precision: place.precision, city: place.city, mode, ...(countryBias ? { countryBias } : {}) },
  };
}
export function quoteReadyLocation(place: LiveLocation | null, globalQuotes = false): boolean {
  // Global selections are resolved and mapped only after a committed search.
  return !!place && (place.global ? globalQuotes : Object.keys(place.refs).length > 0);
}
export async function searchLocalAirports(query: string, countryBias?: string): Promise<LiveLocationSuggestions> {
  if (query.trim().length < 2) return { kind: "ok", places: [] };
  const answer = await getLocalAirportSuggestions({ data: { query, ...(countryBias ? { countryBias } : {}) } });
  return answer.kind === "ok" ? { kind: "ok", places: answer.places.map(p => airportPreview(p, query)) } : answer;
}
export async function searchGlobalSuggestions(
  query: string, providers: readonly LiveProviderId[], countryBias?: string, mode: "autocomplete" | "forward" = "autocomplete",
): Promise<LiveLocationSuggestions> {
  const [legacy, remote] = await Promise.allSettled([
    searchLiveLocations(query, providers),
    query.trim().length >= 3
      ? getGlobalGeoapifySuggestions({ data: { query, mode, ...(countryBias ? { countryBias } : {}) } })
      : Promise.resolve(null),
  ]);
  const existing = legacy.status === "fulfilled" ? legacy.value : null;
  const geo = remote.status === "fulfilled" ? remote.value : null;
  const places = [
    ...(geo?.kind === "ok" ? geo.places.filter(p=>quoteReferencePrecision(p)!==null).map(p => geoapifyPreview(p, query, mode, countryBias)) : []),
    ...(existing?.kind === "ok" ? existing.places : []),
  ];
  if (existing?.kind === "ok" || geo?.kind === "ok") return { kind: "ok", places };
  return { kind: "error", code: geo?.kind === "error" ? geo.code : "unavailable" };
}


// Soft preference only, keep results from other countries and original
// provider ranking within each group. Selection retains original bias for
// exact server-side re-resolution.
export function preferLocationCountry(places:readonly LiveLocation[],countryBias?:string):LiveLocation[]{
  if(!countryBias)return [...places];
  return [...places].sort((a,b)=>Number(b.global?.countryCode===countryBias)-Number(a.global?.countryCode===countryBias));
}
