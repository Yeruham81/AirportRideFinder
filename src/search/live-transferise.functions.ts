/** Public read-only quote gateway. Booking and payment remain on the provider website. */
import { createServerFn } from "@tanstack/react-start";
import { providerAccessPermitted } from "./managed-hosting-policy.server";
import { getRequestHeader, setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { isTransferiseProductionKey } from "@/providers/transferise/production";
import {
  TRANSFERISE_PLACE_ID,
  validTransferiseSelectedSearch,
} from "@/providers/transferise/locations";
import {
  searchTransferisePlacesProduction,
  searchTransferiseSelectedProduction,
} from "@/providers/transferise/production-client.server";
import { allowedPublicOrigin, consumePublicSearchBudget } from "./public-search-security.server";
import type { LiveSearchAvailability, LiveProviderId } from "@/domain/live";

function headers() {
  setResponseHeader("Cache-Control", "no-store, private");
}
const enabled = () => providerAccessPermitted() && process.env["PUBLIC_TRANSFER_SEARCH_ENABLED"] === "true";
const transferiseReady = () =>
  process.env["TRANSFERISE_PUBLIC_ENABLED"] !== "false" &&
  isTransferiseProductionKey(process.env["TRANSFERISE_PRODUCTION_API_KEY"]?.trim());
const providerKey = () => process.env["TRANSFERISE_PRODUCTION_API_KEY"];
async function guard(action: "places" | "quote") {
  headers();
  if (!enabled() || !transferiseReady()) return "unavailable";
  if (!allowedPublicOrigin(getRequestHeader("origin"), process.env["NODE_ENV"] === "development"))
    return "forbidden";
  const header = getRequestHeader("cf-connecting-ip") ?? "";
  const ip = header.length <= 64 && /^[0-9a-f.:]+$/i.test(header) ? header : "unknown";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const client = [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, "0")).join("");
  return consumePublicSearchBudget(client, action) ? null : "rate_limited";
}

export const getLiveSearchAvailability = createServerFn({ method: "POST" }).handler(
  async (): Promise<LiveSearchAvailability> => {
    headers();
    const providers: LiveProviderId[] = [];
    if (enabled()) {
      if (transferiseReady()) providers.push("transferise");
      if (process.env["ALPS2ALPS_PUBLIC_ENABLED"] !== "false") providers.push("alps2alps");
    }
    return { enabled: enabled() && providers.length > 0, providers };
  },
);

export const getLiveTransferisePlaces = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ query: z.string().trim().min(2).max(100) })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const denied = await guard("places");
    if (denied) return { kind: "error" as const, code: denied };
    const result = await searchTransferisePlacesProduction(data.query, {
      key: providerKey(),
      timeoutMs: 8_000,
    });
    // Public callers receive only sanitized status codes and verified location records.
    return result.kind === "ok"
      ? result
      : {
          kind: "error" as const,
          code: result.code === "rate_limited" ? "rate_limited" : "unavailable",
        };
  });

const place = z
  .object({
    id: z.string().max(110).regex(TRANSFERISE_PLACE_ID),
    query: z.string().trim().min(2).max(100),
  })
  .strict();
export const searchLiveTransferise = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        from: place,
        to: place,
        date: z.string().max(32),
        time: z.string().max(32),
        passengers: z.number().int().min(1).max(16),
        currency: z.enum(["EUR", "GBP", "USD"]),
        pickupTimeZone: z.string().max(80),
      })
      .strict()
      .parse(input),
  )
  .handler(async ({ data }) => {
    const denied = await guard("quote");
    if (denied) return { kind: "error" as const, code: denied };
    if (!validTransferiseSelectedSearch(data)) return { kind: "error" as const, code: "invalid" };
    const result = await searchTransferiseSelectedProduction(data, { key: providerKey() });
    if (result.kind !== "ok")
      return {
        kind: "error" as const,
        code:
          result.code === "rate_limited"
            ? "rate_limited"
            : result.code === "selection_unavailable"
              ? "selection_unavailable"
              : result.code === "timeout"
                ? "timeout"
                : "unavailable",
      };
    return result;
  });
