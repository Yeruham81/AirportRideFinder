import type { LiveLocation, LiveProviderId } from "@/domain/live";

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const nameKey = (s: string) => fold(s.replace(/\s*\([A-Z]{3}\)\s*/g, " "));
const wordsContain = (haystack: string, needle: string) => !!needle && (" " + fold(haystack) + " ").includes(" " + needle + " ");
const regions = new Intl.DisplayNames(["en"], { type: "region" });
function sameCountry(place: LiveLocation, other: LiveLocation): boolean {
  if (!place.global || !other.country) return false;
  const code = place.global.countryCode.toUpperCase();
  const aliases: Record<string, string[]> = {
    TR: ["Turkey", "Türkiye", "Turkiye"], GB: ["United Kingdom", "UK", "Great Britain"],
    US: ["United States", "USA", "United States of America"], CH: ["Switzerland"],
  };
  return [code, regions.of(code) ?? "", ...(aliases[code] ?? [])].some(s => fold(s) === fold(other.country!));
}
function area(kind: string) { return ["city", "area", "destination", "resort"].includes(kind); }
function station(kind: string) { return ["station", "train_station"].includes(kind); }
function eligible(place: LiveLocation, candidate: LiveLocation): boolean {
  if (!place.global || candidate.global || !sameCountry(place, candidate)) return false;
  const sameName = nameKey(place.name) === nameKey(candidate.name);
  if (place.kind === "airport") {
    if (candidate.kind !== "airport") return false;
    if (place.iata && candidate.iata) return place.iata === candidate.iata;
    return sameName;
  }
  if (place.kind === "hotel") {
    // A unique hotel name alone is insufficient in a whole country.
    // Require explicit locality in the supplier record as well.
    const city = fold(place.global.city ?? "");
    return candidate.kind === "hotel" && sameName &&
      wordsContain(candidate.name + " " + candidate.label, city);
  }
  if (place.kind === "city") return area(candidate.kind) && sameName;
  if (station(place.kind)) {
    const city = fold(place.global.city ?? "");
    return station(candidate.kind) && sameName && wordsContain(candidate.name + " " + candidate.label, city);
  }
  // No address, generic POI, broad region or unknown-kind substitution.
  return false;
}
export function mapGlobalProviderRefs(
  place: LiveLocation, candidates: readonly LiveLocation[], providers: readonly LiveProviderId[],
): LiveLocation {
  if (!place.global) return place;
  const refs: LiveLocation["refs"] = {};
  for (const provider of providers) {
    const matches = new Map<string, { id: string; query: string }>();
    for (const candidate of candidates) {
      const ref = candidate.refs[provider];
      if (ref && eligible(place, candidate)) matches.set(ref.id, ref);
    }
    // Ambiguous matches must not be guessed.
    if (matches.size === 1) refs[provider] = [...matches.values()][0]!;
  }
  return { ...place, refs };
}
export function mappingQueries(place: LiveLocation): string[] {
  if (!place.global) return [];
  const queries = [place.name, ...(place.kind === "airport" ? [place.iata ?? "", place.global.city ?? ""] : [])]
    .map(s => s.trim()).filter(s => s.length >= 2 && s.length <= 100);
  // At most two lookups per selected location. For airports prefer IATA when available.
  if (place.kind === "airport" && place.iata) return [...new Set([place.iata, place.global.city || place.name])].filter(s => s.length >= 2 && s.length <= 100).slice(0,2);
  return [...new Set(queries)].slice(0,2);
}
