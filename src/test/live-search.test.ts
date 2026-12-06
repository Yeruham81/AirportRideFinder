import { afterEach, describe, expect, it, vi } from "vitest";
import type { LiveLocation, LiveOffer, LiveSearchRequest } from "@/domain/live";
import { buildLiveRequest, parseLiveSearchParams } from "@/search/live-validation";
import { searchLiveTransfers } from "@/search/live-orchestrator";
import { buildLiveViewModel, parseLiveFilters } from "@/search/live-view-model";
import {
  allowedPublicOrigin,
  consumePublicSearchBudget,
  resetPublicSearchBudgetForTests,
} from "@/search/public-search-security.server";
import type { LiveAdapter } from "@/providers/live-registry";

import { LIVE_FROM, LIVE_TO, LIVE_REQUEST, LIVE_OFFER } from "./live-fixtures";
const NOW = new Date("2031-01-01T12:00:00Z");
afterEach(() => {
  vi.useRealTimers();
  resetPublicSearchBudgetForTests();
});

describe("Production search validation", () => {
  const params = {
    from: LIVE_FROM.id,
    to: LIVE_TO.id,
    date: LIVE_REQUEST.date,
    time: LIVE_REQUEST.time,
    tz: LIVE_REQUEST.timeZone,
    pax: 2,
    bags: 2,
    currency: "EUR",
  };
  it("uses canonical provider locations, validates local pickup and includes children and infants", () => {
    expect(buildLiveRequest(params, LIVE_FROM, LIVE_TO, NOW).kind).toBe("ok");
    for (const patch of [
      { date: "2030-01-01" },
      { date: "2032-02-01" },
      { tz: "Europe/London" },
      { pax: 16, children: 1 },
      { seats: 1 },
      { bags: -1 },
      { currency: "XXX" },
    ])
      expect(buildLiveRequest({ ...params, ...patch }, LIVE_FROM, LIVE_TO, NOW).kind).toBe(
        "invalid",
      );
    expect(
      buildLiveRequest({ ...params, from: "forged", children: 1 }, LIVE_FROM, LIVE_TO, NOW).kind,
    ).toBe("invalid");
    expect(
      buildLiveRequest(
        { ...params, children: 1, infants: 1, seats: 1, boosters: 1 },
        LIVE_FROM,
        LIVE_TO,
        NOW,
      ).kind,
    ).toBe("ok");
  });
  it("never converts free-typed labels or demo controls into selected records", () => {
    expect(
      parseLiveSearchParams({
        from: "Antalya",
        pax: "2",
        bags: "2.5",
        demoFail: "all",
        r: "a\nkey",
      }),
    ).toEqual({ from: "Antalya", pax: 2 });
    expect(buildLiveRequest({ ...params, from: "Antalya" }, LIVE_FROM, LIVE_TO, NOW).kind).toBe(
      "invalid",
    );
  });
});

describe("Live comparison model", () => {
  const response = {
    request: LIVE_REQUEST,
    results: [
      {
        providerId: "transferise" as const,
        status: "ok" as const,
        offers: [
          LIVE_OFFER,
          {
            ...LIVE_OFFER,
            id: "2",
            price: { currency: "EUR", minor: 3501 },
            category: "minivan" as const,
            maxPassengers: 6,
            maxLuggage: 6,
          },
          { ...LIVE_OFFER, id: "wrong-currency", price: { currency: "USD", minor: 1000 } },
        ],
      },
    ],
  };
  it("preserves minor-unit amounts, excludes wrong currencies and derives all counts from the same offers", () => {
    const vm = buildLiveViewModel(response, parseLiveFilters({}));
    expect(vm.total).toBe(2);
    expect(vm.count).toBe(2);
    expect(vm.sections.flatMap((s) => s.offers).map((o) => o.price.minor)).toEqual([3000, 3501]);
    expect(vm.categories.reduce((count, c) => count + c.count, 0)).toBe(vm.count);
    expect(
      buildLiveViewModel(response, parseLiveFilters({ min: "30.01", max: "35.01" })).offers.map(
        (o) => o.id,
      ),
    ).toEqual(["2"]);
    expect(buildLiveViewModel(response, parseLiveFilters({ minpax: 6, minbags: 4 })).count).toBe(1);
    expect(buildLiveViewModel(response, parseLiveFilters({ provider: "alps2alps" })).empty).toBe(
      "filters",
    );
  });
  it("keeps starting prices separate, sorts mixed rows and never treats capacity as confirmed",()=>{
    const mixed={...response,startingPrices:{status:"ok" as const,offers:[
      {type:"economy",label:"Economy",category:"economy_sedan" as const,price:{currency:"EUR",minor:1500},priceSource:"min" as const},
      {type:"van",label:"Van",category:"minivan" as const,price:{currency:"EUR",minor:4200},priceSource:"min" as const},
      {type:"bus",label:"Bus",category:"unclassified" as const,price:{currency:"USD",minor:100},priceSource:"min" as const},
    ]}};
    const vm=buildLiveViewModel(mixed,parseLiveFilters({}));
    expect(vm.count).toBe(2);
    expect(vm.startingCount).toBe(2);
    expect(vm.sections[0]?.rows.map(o=>o.kind)).toEqual(["starting","quote"]);
    expect(buildLiveViewModel(mixed,parseLiveFilters({sort:"price_desc"})).sections[0]?.rows.map(o=>o.kind)).toEqual(["quote","starting"]);
    const only=buildLiveViewModel(mixed,parseLiveFilters({provider:"gettransfer",max:"20"}));
    expect(only.count).toBe(0);expect(only.startingCount).toBe(1);expect(only.empty).toBeNull();
    for(const p of [{minpax:1},{minbags:1},{provider:"intui"},{min:"3.001"}])expect(buildLiveViewModel(mixed,parseLiveFilters(p)).startingCount).toBe(0);
    expect(buildLiveViewModel({...mixed,results:[]},parseLiveFilters({})).empty).toBeNull();
    expect(buildLiveViewModel({...mixed,results:[],startingPrices:{status:"error",offers:[]}},parseLiveFilters({})).allFailed).toBe(true);
  });
  it("rejects invalid precision/ranges instead of silently applying a different price filter", () => {
    for (const params of [{ min: "30.001" }, { min: "40", max: "30" }, { max: "-1" }]) {
      const vm = buildLiveViewModel(response, parseLiveFilters(params));
      expect(vm.priceError).toBe(true);
      expect(vm.count).toBe(0);
    }
  });
  it("does not call a successful empty result a failure", () => {
    const vm = buildLiveViewModel(
      {
        ...response,
        results: [
          ...response.results,
          { providerId: "alps2alps", status: "no_offers", offers: [] },
        ],
      },
      parseLiveFilters({}),
    );
    expect(vm.partial).toBe(false);
    expect(vm.failed).toHaveLength(0);
  });
});

describe("Independent live providers", () => {
  const adapter = (
    id: "transferise" | "alps2alps",
    search: LiveAdapter["search"],
  ): LiveAdapter => ({
    provider: { id, displayName: id, brand: "blue", isFictional: false },
    mapLocation: () => null,
    search,
  });
  it("retains verified offers if another provider throws or times out; never fills gaps with samples", async () => {
    const good = adapter("transferise", async () => ({
      providerId: "transferise",
      status: "ok",
      offers: [LIVE_OFFER],
    }));
    const broken = adapter("alps2alps", async () => {
      throw new Error("private upstream detail");
    });
    const response = await searchLiveTransfers(LIVE_REQUEST, [good, broken], 10);
    expect(response.results.map((r) => r.status)).toEqual(["ok", "error"]);
    expect(response.results.flatMap((r) => r.offers)).toEqual([LIVE_OFFER]);
    expect(JSON.stringify(response)).not.toContain("private upstream detail");
    const slow = adapter("alps2alps", () => new Promise(() => {}));
    expect(
      (await searchLiveTransfers(LIVE_REQUEST, [good, slow], 5)).results.map((r) => r.status),
    ).toEqual(["ok", "timeout"]);
  });
});

describe("Public quote access budgets", () => {
  it("allows only this application's exact origins and keeps typing and quote limits distinct", () => {
    expect(allowedPublicOrigin("https://www.airportridefinder.com")).toBe(true);
    for (const origin of [
      undefined,
      "https://www.airportridefinder.com.evil.test",
      "https://other.lovable.app",
      "null",
    ])
      expect(allowedPublicOrigin(origin)).toBe(false);
    for (let i = 0; i < 24; i++)
      expect(consumePublicSearchBudget("visitor", "places", 100)).toBe(true);
    expect(consumePublicSearchBudget("visitor", "places", 100)).toBe(false);
    expect(consumePublicSearchBudget("visitor", "quote", 100)).toBe(true);
    expect(consumePublicSearchBudget("visitor", "places", 60_101)).toBe(true);
  });
  it("counts all three GETs required for a Transferise quote in the shared process budget", () => {
    for (let i = 0; i < 20; i++)
      expect(consumePublicSearchBudget(`visitor-${i}`, "quote", 100)).toBe(true);
    expect(consumePublicSearchBudget("another", "places", 100)).toBe(false);
  });
});
