// Private transport only. Not registered as a public server function.
import type { GlobalLocationResult } from "@/domain/global-location";
import { consumeManagedGeocodeBudget } from "@/search/managed-budget-bridge.server";
import { isManagedHosting } from "@/search/managed-hosting-policy.server";
import { parseGeoapifyResults } from "./normalize";

export const GEOAPIFY_DEBOUNCE_MS = 350;
type Mode = "autocomplete" | "forward";
export interface GeoapifySearchInput {
  query: string;
  countryBias?: string;
  mode?: Mode;
}
interface Options {
  enabled: boolean;
  apiKey: string | undefined;
  reserve: () => boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
}
const fail = (code: Extract<GlobalLocationResult, { kind: "error" }>["code"]): GlobalLocationResult =>
  ({ kind: "error", code });
const MAX_BYTES = 256_000;
async function boundedJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("empty_body");
  if (Number(response.headers.get("content-length")) > MAX_BYTES) {
    await response.body.cancel();
    throw new Error("body_limit");
  }
  const reader = response.body.getReader();
  let size = 0;
  const decoder = new TextDecoder();
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) { await reader.cancel(); throw new Error("body_limit"); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode()) as unknown;
  } finally { reader.releaseLock(); }
}
export function createGeoapifyClient(options: Options) {
  const cache = new Map<string, { until: number; value: GlobalLocationResult }>();
  const pending = new Map<string, Promise<GlobalLocationResult>>();
  const now = options.now ?? Date.now;
  return async function search(input: GeoapifySearchInput): Promise<GlobalLocationResult> {
    const key = options.apiKey?.trim();
    if (!options.enabled || !key || !/^[A-Za-z0-9_-]{16,128}$/.test(key)) return fail("disabled");
    const query = input.query.trim().normalize("NFC");
    const bias = input.countryBias?.toLowerCase();
    const mode = input.mode ?? "autocomplete";
    if (query.length < 3 || query.length > 160 || /[\u0000-\u001f\u007f]/.test(query) ||
      query.includes(key) || (bias !== undefined && !/^[a-z]{2}$/.test(bias)) ||
      !["autocomplete", "forward"].includes(mode)) return fail("invalid");
    const cacheKey = JSON.stringify([mode, bias ?? "", query]);
    const hit = cache.get(cacheKey);
    if (hit && hit.until > now()) return structuredClone(hit.value);
    const current = pending.get(cacheKey);
    if (current) return structuredClone(await current);
    if (pending.size >= 8) return fail("rate_limited");
    try { if (!options.reserve()) return fail("rate_limited"); }
    catch { return fail("rate_limited"); }
    const request = (async (): Promise<GlobalLocationResult> => {
      const url = new URL("https://api.geoapify.com/v1/geocode/" + (mode === "forward" ? "search" : "autocomplete"));
      url.searchParams.set("apiKey", key);
      url.searchParams.set("text", query);
      url.searchParams.set("format", "json");
      url.searchParams.set("lang", "en");
      url.searchParams.set("limit", "8");
      // Soft country preference only. No implicit IP bias for server-side calls.
      url.searchParams.set("bias", bias ? "countrycode:" + bias : "none");
      const signal = AbortSignal.timeout(8500);
      try {
        const response = await (options.fetchImpl ?? fetch)(url.toString(), {
          method: "GET", redirect: "manual", signal, headers: { Accept: "application/json" },
        });
        if (!response.ok) {
          await response.body?.cancel();
          return fail(response.status === 429 ? "rate_limited" : "unavailable");
        }
        const places = parseGeoapifyResults(await boundedJson(response), key);
        if (!places || JSON.stringify(places).includes(key)) return fail("unavailable");
        const value: GlobalLocationResult = { kind: "ok", places };
        for (const [k, item] of cache) if (item.until <= now()) cache.delete(k);
        if (cache.size >= 256) cache.delete(cache.keys().next().value!);
        cache.set(cacheKey, { until: now() + (places.length ? 15 * 60_000 : 60_000), value });
        return value;
      } catch { return fail(signal.aborted ? "timeout" : "unavailable"); }
    })().finally(() => pending.delete(cacheKey));
    pending.set(cacheKey, request);
    return structuredClone(await request);
  };
}

// Only the managed Node runtime may use the future production transport.
// This factory is not imported by any route or client bundle.
export function createManagedGeoapifyClient() {
  return createGeoapifyClient({
    enabled: isManagedHosting() && process.env["ARF_GEOAPIFY_ENABLED"] === "true",
    apiKey: process.env["GEOAPIFY_API_KEY"],
    reserve: () => consumeManagedGeocodeBudget(),
  });
}
