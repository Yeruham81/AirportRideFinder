import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({
  places: vi.fn(),
  quote: vi.fn(),
  origin: "https://www.airportridefinder.com",
  ip: "192.0.2.1",
  host: "www.airportridefinder.com",
}));
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (value: unknown) => value;
    const builder = {
      validator: (fn: typeof validate) => {
        validate = fn;
        return builder;
      },
      handler: (fn: (input: { data: unknown }) => unknown) => (input?: { data: unknown }) =>
        fn({ data: validate(input?.data) }),
    };
    return builder;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getRequest: () => new Request("https://" + mock.host + "/", {
    headers: mock.ip ? { "cf-connecting-ip": mock.ip } : {},
  }),
  getRequestHeader: (name: string) =>
    name === "origin" ? mock.origin : name === "cf-connecting-ip" ? mock.ip : undefined,
  setResponseHeader: vi.fn(),
}));
vi.mock("@/providers/transferise/production-client.server", () => ({
  searchTransferisePlacesProduction: mock.places,
  searchTransferiseSelectedProduction: mock.quote,
}));
import {
  getLiveSearchAvailability,
  getLiveTransferisePlaces,
  searchLiveTransferise,
} from "@/search/live-transferise.functions";
import { resetPublicSearchBudgetForTests } from "@/search/public-search-security.server";
const KEY = "tfx_fake_public_gateway_test_key";
const INPUT = {
  from: { id: "airport:1", query: "Antalya" },
  to: { id: "hotel:811", query: "Rixos" },
  date: "2026-12-13",
  time: "14:00",
  passengers: 2,
  currency: "EUR" as const,
  pickupTimeZone: "Europe/Istanbul",
};
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  vi.clearAllMocks();
  resetPublicSearchBudgetForTests();
  mock.origin = "https://www.airportridefinder.com";
  mock.ip = "192.0.2.1";
  mock.host = "www.airportridefinder.com";
  vi.stubEnv("ARF_CLIENT_ID_SECRET", undefined);
  vi.stubEnv("ARF_MANAGED_NODE", undefined);
  vi.stubEnv("ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED", undefined);
  vi.stubEnv("ARF_MANAGED_ALPS_PUBLIC_ENABLED", undefined);
  vi.stubEnv("PUBLIC_TRANSFER_SEARCH_ENABLED", "true");
  vi.stubEnv("TRANSFERISE_PRODUCTION_API_KEY", KEY);
  vi.stubEnv("TRANSFERISE_PUBLIC_ENABLED", undefined);
  vi.stubEnv("ALPS2ALPS_PUBLIC_ENABLED", undefined);
  mock.places.mockResolvedValue({ kind: "ok", places: [] });
  mock.quote.mockResolvedValue({ kind: "ok", offers: [], bookingUrl: null });
});
afterEach(() => {
  delete (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("arf.managed-budget.v1")];
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Public production gateway", () => {
  it("fails closed on managed hosting even with all provider flags and a key", async () => {
    vi.stubEnv("ARF_MANAGED_NODE", "true");
    expect(await getLiveSearchAvailability()).toEqual({ enabled: false, providers: [] });
    expect(await getLiveTransferisePlaces({ data: { query: "Antalya" } })).toMatchObject({ kind: "error", code: "unavailable" });
    expect(await searchLiveTransferise({ data: INPUT })).toMatchObject({ kind: "error", code: "unavailable" });
    expect(mock.places).not.toHaveBeenCalled();
    expect(mock.quote).not.toHaveBeenCalled();
  });
  it("opts in only Transferise, denies absent durable quota, and never trusts forwarded identity", async () => {
    vi.stubEnv("ARF_MANAGED_NODE", "true");
    vi.stubEnv("ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED", "true");
    expect(await getLiveSearchAvailability()).toEqual({ enabled: false, providers: [] });
    vi.stubEnv("TRANSFERISE_PUBLIC_ENABLED", "true");
    vi.stubEnv("ALPS2ALPS_PUBLIC_ENABLED", "true");
    expect(await getLiveSearchAvailability()).toEqual({ enabled: true, providers: ["transferise"] });
    expect(await searchLiveTransferise({ data: INPUT })).toEqual({kind:"error",code:"rate_limited"});
    expect(mock.quote).not.toHaveBeenCalled();
    const publicBudget = vi.fn(() => true);
    (globalThis as unknown as Record<symbol, unknown>)[Symbol.for("arf.managed-budget.v1")] = { publicBudget };
    for (const ip of ["", "8.8.8.8", "1.1.1.1", "invalid"]) {
      mock.ip = ip;
      await searchLiveTransferise({data: INPUT});
    }
    expect(mock.quote).toHaveBeenCalledTimes(4);
    expect(publicBudget.mock.calls).toHaveLength(4);
    expect(publicBudget).toHaveBeenCalledWith("0".repeat(64), "quote", Date.now());
    expect(publicBudget.mock.calls.every(args => JSON.stringify(args) === JSON.stringify(["0".repeat(64),"quote",Date.now()]))).toBe(true);
    mock.host = "airportridefinder.com";
    expect(await searchLiveTransferise({data: INPUT})).toEqual({kind:"error",code:"forbidden"});
    mock.host = "www.airportridefinder.com";
    mock.origin = "https://airportridefinder.lovable.app";
    expect(await getLiveTransferisePlaces({data:{query:"Antalya"}})).toEqual({kind:"error",code:"forbidden"});
    expect(publicBudget).toHaveBeenCalledTimes(4);
    mock.origin = "https://www.airportridefinder.com";
    publicBudget.mockReturnValue(false);
    expect(await searchLiveTransferise({data:INPUT})).toEqual({kind:"error",code:"rate_limited"});
    expect(mock.quote).toHaveBeenCalledTimes(4);
  });
  it("allows independent and simultaneous opt-in for the two public-ready providers only", async () => {
    vi.stubEnv("ARF_MANAGED_NODE", "true");
    vi.stubEnv("ARF_MANAGED_ALPS_PUBLIC_ENABLED", "true");
    expect(await getLiveSearchAvailability()).toEqual({enabled:false,providers:[]});
    vi.stubEnv("ALPS2ALPS_PUBLIC_ENABLED", "true");
    expect(await getLiveSearchAvailability()).toEqual({enabled:true,providers:["alps2alps"]});
    expect(await searchLiveTransferise({data:INPUT})).toEqual({kind:"error",code:"unavailable"});
    vi.stubEnv("ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED", "true");
    vi.stubEnv("TRANSFERISE_PUBLIC_ENABLED", "true");
    expect(await getLiveSearchAvailability()).toEqual({enabled:true,providers:["transferise","alps2alps"]});
    vi.stubEnv("ALPS2ALPS_PUBLIC_ENABLED", "false");
    expect(await getLiveSearchAvailability()).toEqual({enabled:true,providers:["transferise"]});
    vi.stubEnv("PUBLIC_TRANSFER_SEARCH_ENABLED", "false");
    expect(await getLiveSearchAvailability()).toEqual({enabled:false,providers:[]});
    expect(mock.quote).not.toHaveBeenCalled();
    expect(mock.places).not.toHaveBeenCalled();
  });
  it("defaults off even when live secrets exist and does not expose credential values", async () => {
    vi.stubEnv("PUBLIC_TRANSFER_SEARCH_ENABLED", undefined);
    expect(await getLiveSearchAvailability()).toEqual({ enabled: false, providers: [] });
    expect(await getLiveTransferisePlaces({ data: { query: "Antalya" } })).toMatchObject({
      kind: "error",
      code: "unavailable",
    });
    expect(await searchLiveTransferise({ data: INPUT })).toMatchObject({
      kind: "error",
      code: "unavailable",
    });
    expect(mock.quote).not.toHaveBeenCalled();
    expect(mock.places).not.toHaveBeenCalled();
  });
  it("enables only approved, configured live providers without accepting a sandbox credential", async () => {
    expect(await getLiveSearchAvailability()).toEqual({
      enabled: true,
      providers: ["transferise", "alps2alps"],
    });
    vi.stubEnv("TRANSFERISE_PRODUCTION_API_KEY", "tfx_test_fake");
    expect(await getLiveSearchAvailability()).toEqual({ enabled: true, providers: ["alps2alps"] });
    expect(await searchLiveTransferise({ data: INPUT })).toMatchObject({
      kind: "error",
      code: "unavailable",
    });
    expect(mock.quote).not.toHaveBeenCalled();
  });
  it("rejects cross-origin calls and invalid trips before provider access", async () => {
    mock.origin = "https://evil.test";
    expect(await getLiveTransferisePlaces({ data: { query: "Antalya" } })).toMatchObject({
      kind: "error",
      code: "forbidden",
    });
    mock.origin = "https://www.airportridefinder.com";
    expect(await searchLiveTransferise({ data: { ...INPUT, to: INPUT.from } })).toMatchObject({
      kind: "error",
      code: "invalid",
    });
    expect(mock.quote).not.toHaveBeenCalled();
    expect(mock.places).not.toHaveBeenCalled();
  });
  it("rejects missing or malformed client identity before supplier access", async () => {
    for (const ip of ["", "1.2.3.4, 5.6.7.8", "999.0.0.1", "127.0.0.1"]) {
      mock.ip = ip;
      expect(await getLiveTransferisePlaces({ data: { query: "Antalya" } })).toMatchObject({ kind: "error", code: "forbidden" });
    }
    expect(mock.places).not.toHaveBeenCalled();
  });
  it("keeps the key server-side, enforces quote budgets and sanitizes upstream failures", async () => {
    for (let i = 0; i < 6; i++) await searchLiveTransferise({ data: INPUT });
    expect(mock.quote).toHaveBeenCalledTimes(6);
    expect(mock.quote).toHaveBeenLastCalledWith(INPUT, { key: KEY });
    expect(await searchLiveTransferise({ data: INPUT })).toEqual({
      kind: "error",
      code: "rate_limited",
    });
    resetPublicSearchBudgetForTests();
    mock.quote.mockResolvedValue({
      kind: "error",
      code: "http_error",
      request: { providerCode: KEY, httpStatus: 500 },
    });
    const result = await searchLiveTransferise({ data: INPUT });
    expect(result).toEqual({ kind: "error", code: "unavailable" });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });
});
