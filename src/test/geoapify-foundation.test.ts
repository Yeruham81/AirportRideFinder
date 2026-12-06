import { describe, expect, it, vi } from "vitest";
import { quoteReferencePrecision } from "@/domain/global-location";
import { parseGeoapifyResults } from "@/providers/geoapify/normalize";
import { createGeoapifyClient } from "@/providers/geoapify/client.server";

const key = "fake_test_key_123456789";
const hotel = {
  place_id: "example", name: "Hotel Example", formatted: "Hotel Example, Bangkok, Thailand",
  country_code: "th", country: "Thailand", city: "Bangkok", lat: 13.7, lon: 100.5,
  category: "accommodation.hotel", result_type: "amenity",
  timezone: { name: "Asia/Bangkok" }, datasource: { attribution: "OpenStreetMap contributors" },
};
const response = () => new Response(JSON.stringify({ results: [hotel] }), { status: 200 });
describe("Geoapify isolated foundation", () => {
  it("retains explicit coordinates, type, time zone and attribution", () => {
    expect(parseGeoapifyResults({ results: [hotel] })?.[0]).toMatchObject({
      id: "geoapify|example", kind: "hotel", precision: "point", timeZone: "Asia/Bangkok",
      coords: { lat: 13.7, lng: 100.5 }, attribution: "OpenStreetMap contributors",
    });
  });
  it("never guesses an airport from a hotel name or accepts invalid coordinates", () => {
    const rows = [
      { ...hotel, name: "Airport hotel" },
      { ...hotel, place_id: "bad", lat: 100 },
      { ...hotel, place_id: "city", category: null, result_type: "city", timezone: { name: "invalid" } },
      { ...hotel, place_id: "unknown", category: null, result_type: "unknown" },
      { ...hotel, place_id: key },
    ];
    const result = parseGeoapifyResults({ results: rows }, key);
    expect(result?.map(x => [x.kind, x.precision])).toEqual([["hotel","point"],["city","area"],["unknown","unknown"]]);
    expect(result?.[1]?.timeZone).toBeNull();
    expect(parseGeoapifyResults({ results: null })).toBeNull();
  });
  it("recognizes documented named landmark categories and permits limited area references without inventing exact addresses",()=>{
    const base={...hotel,country_code:"gb",city:"London",name:"Trafalgar Square",formatted:"Trafalgar Square, London, United Kingdom"};
    const rows=["street","suburb","district","city","postcode","county","state","country","unknown"].map(t=>({...base,place_id:t,category:null,result_type:t}));
    const result=rows.map(r=>parseGeoapifyResults({results:[r]})![0]!);
    expect(result.map(quoteReferencePrecision)).toEqual(["area_reference","area_reference","area_reference","area_reference",null,null,null,null,null]);
    const landmark=parseGeoapifyResults({results:[{...base,category:"tourism.sights",result_type:"unknown"}]})![0]!;
    expect(landmark.kind).toBe("poi");
    expect(quoteReferencePrecision(landmark)).toBe("point");
    const broad=parseGeoapifyResults({results:[{...base,category:"tourism.sights",result_type:"country"}]})![0]!;
    expect(quoteReferencePrecision(broad)).toBeNull();
  });
  it("fails closed for disabled, invalid or denied requests", async () => {
    const fetchImpl = vi.fn(async () => response());
    const reserve = vi.fn(() => false);
    const disabled = createGeoapifyClient({ enabled: false, apiKey: key, reserve, fetchImpl });
    expect(await disabled({ query: "Bangkok" })).toEqual({ kind: "error", code: "disabled" });
    const client = createGeoapifyClient({ enabled: true, apiKey: key, reserve, fetchImpl });
    expect(await client({ query: "a" })).toEqual({ kind: "error", code: "invalid" });
    expect(await client({ query: "Bangkok", countryBias: "Thailand" })).toEqual({ kind: "error", code: "invalid" });
    expect(await client({ query: "Bangkok" })).toEqual({ kind: "error", code: "rate_limited" });
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
  it("deduplicates concurrent calls, caches successful results and expires them", async () => {
    let now = 1000;
    const reserve = vi.fn(() => true);
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => response());
    const client = createGeoapifyClient({ enabled: true, apiKey: key, reserve, fetchImpl, now: () => now });
    const [a,b] = await Promise.all([client({ query: "Bangkok" }), client({ query: "Bangkok" })]);
    expect(a).toEqual(b);
    expect(await client({ query: "Bangkok" })).toEqual(a);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(reserve).toHaveBeenCalledTimes(1);
    const url = new URL(String(fetchImpl.mock.calls[0]?.[0]));
    expect(url.origin + url.pathname).toBe("https://api.geoapify.com/v1/geocode/autocomplete");
    expect(url.searchParams.get("bias")).toBe("none");
    expect(JSON.stringify(a)).not.toContain(key);
    now += 15 * 60_000 + 1;
    await client({ query: "Bangkok" });
    await client({ query: "Bangkok", countryBias: "th", mode: "forward" });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const fallback = new URL(String(fetchImpl.mock.calls[2]?.[0]));
    expect(fallback.pathname).toBe("/v1/geocode/search");
    expect(fallback.searchParams.get("bias")).toBe("countrycode:th");
    expect(fallback.searchParams.has("filter")).toBe(false);
  });
  it("does not follow redirects, expose errors, retry or cache failures", async () => {
    const fetchImpl = vi.fn(async () => new Response(key, { status: 429 }));
    const client = createGeoapifyClient({ enabled: true, apiKey: key, reserve: () => true, fetchImpl });
    expect(await client({ query: "Bangkok" })).toEqual({ kind: "error", code: "rate_limited" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await client({ query: "Bangkok" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
