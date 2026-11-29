import type { LiveLocation, LiveProviderId } from "@/domain/live";
import type { TransferisePlaceSuggestions } from "@/providers/transferise/locations";
import {
  fetchAlpsLocations,
  fetchAlpsRouteCatalog,
  suggestAlpsCatalogLocations,
  type AlpsPublicLocation,
  type AlpsRouteCatalogResult,
} from "@/providers/alps2alps/public-quote";
import { getLiveTransferisePlaces } from "./live-transferise.functions";
import { parseLiveLocationId } from "./live-validation";

export type LiveLocationSuggestions =
  { kind: "ok"; places: LiveLocation[] } | { kind: "error"; code: string };
const normalized = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
const countryAliases: Record<string, string> = {
  ch: "switzerland",
  fr: "france",
  it: "italy",
  at: "austria",
  de: "germany",
  tr: "turkiye",
  turkey: "turkiye",
};
const countryKey = (value: string | null) =>
  value ? (countryAliases[normalized(value)] ?? normalized(value)) : "";
const kindKey = (value: string) =>
  ["resort", "city", "destination"].includes(value) ? "area" : value;
const nameKey = (value: string) => normalized(value.replace(/\s*\([A-Z]{3}\)\s*/g, " "));

/** Exact, unique area/airport names in the same country only. Hotels never match an area. */
function identity(place: LiveLocation): string | null {
  const country = countryKey(place.country);
  const kind = kindKey(place.kind);
  if (!country || !["airport", "area", "train_station"].includes(kind)) return null;
  return `${kind}|${country}|${nameKey(place.name)}`;
}

export function mergeLiveLocations(places: readonly LiveLocation[]): LiveLocation[] {
  const groups = new Map<string, LiveLocation[]>();
  for (const place of places) {
    const key = identity(place) ?? place.id;
    groups.set(key, [...(groups.get(key) ?? []), place]);
  }
  const result: LiveLocation[] = [];
  for (const group of groups.values()) {
    const providers = group.map((p) => Object.keys(p.refs)[0]);
    if (group.length > 1 && new Set(providers).size === group.length) {
      const first = group.find((p) => p.refs.transferise) ?? group[0]!;
      result.push({
        ...first,
        timeZone: first.timeZone ?? group.find((p) => p.timeZone)?.timeZone ?? null,
        refs: Object.assign({}, ...group.map((p) => p.refs)),
      });
    } else result.push(...group); // Duplicate provider names remain separate selectable IDs.
  }
  return result;
}

/** Read an explicit country suffix from the supplier label, never infer it from a city name. */
function labelledCountry(label: string): string | null {
  const suffix = normalized(label.split(",").at(-1) ?? "");
  return (
    ["Switzerland", "France", "Italy", "Austria", "Germany"].find(
      (country) => normalized(country) === suffix,
    ) ?? null
  );
}

export function transferiseLiveLocations(result: TransferisePlaceSuggestions): LiveLocation[] {
  return result.kind !== "ok"
    ? []
    : result.places.map((place) => ({
        ...place,
        country: place.country ?? labelledCountry(place.label),
        id: `transferise|${place.id}`,
        refs: { transferise: { id: place.id, query: place.searchQuery } },
      }));
}
export function alpsLiveLocation(place: AlpsPublicLocation, query: string): LiveLocation {
  const zone: Record<string, string> = {
    switzerland: "Europe/Zurich",
    france: "Europe/Paris",
    italy: "Europe/Rome",
    austria: "Europe/Vienna",
    germany: "Europe/Berlin",
  };
  return {
    id: `alps2alps|${place.code}`,
    name: place.name,
    label: place.name + (place.country ? `, ${place.country}` : ""),
    kind: place.type,
    country: place.country || null,
    iata: null,
    timeZone: zone[countryKey(place.country)] ?? "Europe/Zurich",
    searchQuery: query,
    refs: { alps2alps: { id: place.code, query } },
  };
}

let catalog: { value: AlpsRouteCatalogResult; until: number } | null = null;
let catalogRequest: Promise<AlpsRouteCatalogResult> | null = null;
export async function loadLiveAlpsCatalog() {
  if (catalog && catalog.until > Date.now()) return catalog.value;
  if (catalogRequest) return catalogRequest;
  catalogRequest = fetchAlpsRouteCatalog()
    .then((value) => {
      catalog = { value, until: Date.now() + (value.status === "ok" ? 300_000 : 15_000) };
      return value;
    })
    .finally(() => {
      catalogRequest = null;
    });
  return catalogRequest;
}
const cache = new Map<string, { until: number; result: LiveLocationSuggestions }>();
const pending = new Map<string, Promise<LiveLocationSuggestions>>();

export async function searchLiveLocations(
  query: string,
  providers: readonly LiveProviderId[],
): Promise<LiveLocationSuggestions> {
  const term = query.trim();
  if (!term || term.length > 100) return { kind: "ok", places: [] };
  const key = providers.join(",") + "|" + normalized(term);
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.result;
  const current = pending.get(key);
  if (current) return current;
  const request = (async (): Promise<LiveLocationSuggestions> => {
    const answers = await Promise.allSettled([
      providers.includes("transferise") && term.length >= 2
        ? getLiveTransferisePlaces({ data: { query: term } })
        : Promise.resolve(null),
      providers.includes("alps2alps") ? loadLiveAlpsCatalog() : Promise.resolve(null),
      providers.includes("alps2alps") && term.length >= 2
        ? fetchAlpsLocations(term)
        : Promise.resolve(null),
    ]);
    const tf = answers[0]?.status === "fulfilled" ? answers[0].value : null;
    const routes = answers[1]?.status === "fulfilled" ? answers[1].value : null;
    const remote = answers[2]?.status === "fulfilled" ? answers[2].value : null;
    const alps = new Map<string, AlpsPublicLocation>();
    if (routes?.status === "ok")
      for (const place of suggestAlpsCatalogLocations(routes.catalog, term, undefined, 30))
        alps.set(place.code, place);
    if (remote?.status === "ok") for (const place of remote.locations) alps.set(place.code, place);
    const places = mergeLiveLocations([
      ...transferiseLiveLocations(tf ?? { kind: "error", code: "unavailable" }),
      ...[...alps.values()].map((place) => alpsLiveLocation(place, term)),
    ]).sort(
      (a, b) =>
        Number(!nameKey(a.name).startsWith(normalized(term))) -
          Number(!nameKey(b.name).startsWith(normalized(term))) || a.name.localeCompare(b.name),
    );
    const anySuccess =
      tf?.kind === "ok" || routes?.status === "ok" || remote?.status === "ok" || term.length < 2;
    const result: LiveLocationSuggestions = anySuccess
      ? { kind: "ok", places: places.slice(0, 35) }
      : {
          kind: "error",
          code: tf?.kind === "error" && tf.code === "rate_limited" ? "rate_limited" : "unavailable",
        };
    if (cache.size >= 60) cache.delete(cache.keys().next().value!);
    cache.set(key, {
      result,
      until: Date.now() + (result.kind === "ok" && places.length ? 300_000 : 10_000),
    });
    return result;
  })().finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

/** Restore only provider records actually resolved from the URL's selected IDs. */
export async function resolveLiveSelection(
  id: string | undefined,
  query: string | undefined,
  providers: readonly LiveProviderId[],
): Promise<LiveLocation | null> {
  const reference = parseLiveLocationId(id);
  if (!reference || !query || query.length > 100 || !providers.includes(reference.provider))
    return null;
  const result = await searchLiveLocations(query, providers);
  if (result.kind !== "ok") return null;
  const place = result.places.find(
    (p) => p.id === id || p.refs[reference.provider]?.id === reference.id,
  );
  return place ? { ...place, id: id!, searchQuery: query } : null;
}
