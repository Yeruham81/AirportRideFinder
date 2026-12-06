import { createServerFn } from "@tanstack/react-start";
import { getRequest, getRequestHeader, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { globalLocationPreviewEnabled } from "./global-location-policy.server";
import { consumeManagedGeocodeLookupBudget } from "./managed-budget-bridge.server";
import { getAirportCatalog } from "./airport-catalog.server";
import { createManagedGeoapifyClient } from "@/providers/geoapify/client.server";
import type { GlobalLocationResult } from "@/domain/global-location";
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
