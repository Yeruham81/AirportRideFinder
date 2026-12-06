import { getAirportCatalog } from "./airport-catalog.server";
import type { CatalogAirport } from "./airport-catalog";
import type { GlobalLocation, GlobalLocationResult } from "@/domain/global-location";
import { createManagedGeoapifyClient, type GeoapifySearchInput } from "@/providers/geoapify/client.server";

export interface GlobalSelectionIdentity {
  id: string;
  query: string;
  mode: "autocomplete" | "forward";
  countryBias?: string | undefined;
}
export type ResolvedGlobalRecord =
  | { kind: "airport"; place: CatalogAirport }
  | { kind: "geoapify"; place: GlobalLocation }
  | { kind: "error" };
let geocoder: ReturnType<typeof createManagedGeoapifyClient> | undefined;
export function searchGeoapify(input: GeoapifySearchInput): Promise<GlobalLocationResult> {
  geocoder ??= createManagedGeoapifyClient();
  return geocoder(input);
}
// Callers must perform their own authentication, feature gates and rate limits.
export async function resolveGlobalRecord(data: GlobalSelectionIdentity): Promise<ResolvedGlobalRecord> {
  if (data.id.startsWith("ourairports|")) {
    const place = getAirportCatalog().resolve(data.id);
    return place ? { kind: "airport", place } : { kind: "error" };
  }
  if (!data.id.startsWith("geoapify|") || data.query.trim().length < 3) return { kind: "error" };
  const result = await searchGeoapify({
    query: data.query, mode: data.mode,
    ...(data.countryBias ? { countryBias: data.countryBias } : {}),
  });
  const place = result.kind === "ok" ? result.places.find(p => p.id === data.id) : undefined;
  return place ? { kind: "geoapify", place } : { kind: "error" };
}
