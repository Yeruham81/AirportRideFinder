import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { globalLocationPreviewEnabled, globalLocationQuotesEnabled } from "./global-location-policy.server";
import { consumeManagedGeocodeLookupBudget } from "./managed-budget-bridge.server";
import { getAirportCatalog } from "./airport-catalog.server";
import { createManagedGeoapifyClient } from "@/providers/geoapify/client.server";
import type { GlobalLocation, GlobalLocationResult } from "@/domain/global-location";
import type { CatalogAirport } from "./airport-catalog";

const query = z.string().trim().min(2).max(100);
const bias = z.string().regex(/^[a-z]{2}$/).optional();
function guard() {
  setResponseHeader("Cache-Control", "private, no-store");
  if (!globalLocationPreviewEnabled()) return "disabled" as const;
  if (getRequestHeader("origin") !== "https://www.airportridefinder.com" ||
      new URL(getRequest().url).hostname !== "www.airportridefinder.com") return "unavailable" as const;
  return consumeManagedGeocodeLookupBudget() ? null : "rate_limited" as const;
}

export const getLocalAirportSuggestions = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({ query, countryBias: bias }).strict().parse(input))
  .handler(async ({ data }): Promise<{ kind: "ok"; places: CatalogAirport[] } | { kind: "error"; code: string }> => {
    const denied = guard();
    if (denied) return { kind: "error", code: denied };
    return { kind: "ok", places: getAirportCatalog().search(data.query, data.countryBias) };
  });

let geocoder: ReturnType<typeof createManagedGeoapifyClient> | undefined;
export const getGlobalGeoapifySuggestions = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({
    query: query.min(3), countryBias: bias, mode: z.enum(["autocomplete", "forward"]),
  }).strict().parse(input))
  .handler(async ({ data }): Promise<GlobalLocationResult> => {
    const denied = guard();
    if (denied) return { kind: "error", code: denied };
    geocoder ??= createManagedGeoapifyClient();
    return geocoder({
      query: data.query, mode: data.mode,
      ...(data.countryBias ? { countryBias: data.countryBias } : {}),
    });
  });

// Reconstruct a selected record from the immutable local catalogue or an exact
// Geoapify ID in the original search context. Never accept client coordinates.
export const resolveGlobalLocation = createServerFn({ method: "POST" })
  .validator((input: unknown) => z.object({
    id: z.string().min(1).max(524).regex(/^(?:ourairports\|[1-9]\d{0,15}|geoapify\|[^\u0000-\u001f\u007f]{1,512})$/),
    query, countryBias: bias, mode: z.enum(["autocomplete", "forward"]),
  }).strict().parse(input))
  .handler(async ({ data }): Promise<
    { kind: "airport"; place: CatalogAirport } | { kind: "geoapify"; place: GlobalLocation } | { kind: "error" }
  > => {
    if (guard() || !globalLocationQuotesEnabled()) return { kind: "error" };
    if (data.id.startsWith("ourairports|")) {
      const place = getAirportCatalog().resolve(data.id);
      return place ? { kind: "airport", place } : { kind: "error" };
    }
    if (data.query.length < 3) return { kind: "error" };
    geocoder ??= createManagedGeoapifyClient();
    const result = await geocoder({
      query: data.query, mode: data.mode,
      ...(data.countryBias ? { countryBias: data.countryBias } : {}),
    });
    const place = result.kind === "ok" ? result.places.find(p => p.id === data.id) : undefined;
    return place ? { kind: "geoapify", place } : { kind: "error" };
  });
