import type { LiveLocation, LiveProviderId } from "@/domain/live";
import { resolveGlobalLocation } from "./global-location.functions";
import { airportPreview, geoapifyPreview } from "./global-location-ui";
import { resolveLiveSelection, searchLiveLocations } from "./live-locations";
import { mapGlobalProviderRefs, mappingQueries } from "./global-provider-mapping";

export async function resolveMappedSelection(
  id: string | undefined, query: string | undefined, providers: readonly LiveProviderId[],
  enabled: boolean, mode?: string, countryBias?: string,
): Promise<LiveLocation | null> {
  const global = id?.startsWith("geoapify|") || id?.startsWith("ourairports|");
  if (!global) return resolveLiveSelection(id, query, providers);
  if (!enabled || !id || !query || query.length > 100 ||
      (mode !== undefined && mode !== "autocomplete" && mode !== "forward") ||
      (countryBias !== undefined && !/^[a-z]{2}$/.test(countryBias))) return null;
  const lookupMode = mode === "forward" ? "forward" : "autocomplete";
  const resolved = await resolveGlobalLocation({ data: {
    id, query, mode: lookupMode, ...(countryBias ? { countryBias } : {}),
  } });
  if (resolved.kind === "error") return null;
  const place = resolved.kind === "airport" ? airportPreview(resolved.place, query) :
    geoapifyPreview(resolved.place, query, lookupMode, countryBias);
  if (place.id !== id) return null;
  const answers = await Promise.allSettled(mappingQueries(place).map(term => searchLiveLocations(term, providers)));
  const candidates = answers.flatMap(a => a.status === "fulfilled" && a.value.kind === "ok" ? a.value.places : []);
  return mapGlobalProviderRefs(place, candidates, providers);
}
