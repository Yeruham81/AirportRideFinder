import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = new Map<string,string>();
const fakeWindow = {
  location: { origin: "https://www.airportridefinder.com", pathname: "/search", href: "https://www.airportridefinder.com/search?fromq=PRIVATE_ADDRESS" },
  localStorage: {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k,v),
  },
  dataLayer: [] as unknown[],
  "ga-disable-G-Y7CJTR9LW1": false,
};
const commands = () => fakeWindow.dataLayer.map(entry => Array.from(entry as ArrayLike<unknown>));
beforeEach(() => {
  vi.resetModules();
  storage.clear();
  fakeWindow.location.origin = "https://www.airportridefinder.com";
  fakeWindow.dataLayer.length = 0;
  vi.stubGlobal("window",fakeWindow);
});
afterEach(() => {
  document.getElementById("arf-ga4")?.remove();
  vi.unstubAllGlobals();
});
describe("consent-gated GA4", () => {
  it("makes no tag or event before acceptance or after rejection", async () => {
    const a = await import("@/lib/analytics");
    a.syncAnalyticsPage("/");
    expect(document.getElementById("arf-ga4")).toBeNull();
    expect(commands()).toEqual([]);
    a.saveAnalyticsConsent("denied");
    a.syncAnalyticsPage("/search");
    expect(commands()).toEqual([]);
    expect(document.getElementById("arf-ga4")).toBeNull();
  });
  it("initializes once, strips search query, counts distinct public paths only, and disables on withdrawal", async () => {
    const a = await import("@/lib/analytics");
    a.saveAnalyticsConsent("granted");
    a.syncAnalyticsPage("/");
    a.syncAnalyticsPage("/");
    a.syncAnalyticsPage("/search");
    a.syncAnalyticsPage("/search");
    expect(document.querySelectorAll("#arf-ga4")).toHaveLength(1);
    expect(commands().filter(c=>c[0]==="event").map(c=>c[2])).toEqual([
      expect.objectContaining({page_location:"https://www.airportridefinder.com/"}),
      expect.objectContaining({page_location:"https://www.airportridefinder.com/search"}),
    ]);
    expect(JSON.stringify(commands())).not.toContain("PRIVATE_ADDRESS");
    expect(commands()[0]).toEqual(["consent","default",expect.objectContaining({analytics_storage:"denied",ad_storage:"denied"})]);
    expect(commands().find(c=>c[0]==="config")?.[2]).toMatchObject({send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});
    a.syncAnalyticsPage("/intui-preview");
    expect(fakeWindow["ga-disable-G-Y7CJTR9LW1"]).toBe(true);
    a.saveAnalyticsConsent("denied");
    const count=commands().filter(c=>c[0]==="event").length;
    a.syncAnalyticsPage("/");
    expect(commands().filter(c=>c[0]==="event")).toHaveLength(count);
  });
  it("never loads on alternate hosts", async () => {
    fakeWindow.location.origin="https://example.hostingersite.com";
    const a=await import("@/lib/analytics");
    a.saveAnalyticsConsent("granted");
    a.syncAnalyticsPage("/");
    expect(document.getElementById("arf-ga4")).toBeNull();
    expect(commands()).toEqual([]);
  });
});

describe("custom transfer events", () => {
  it("only emits bounded allowlisted data with consent, and never replays denied events", async () => {
    const a = await import("@/lib/analytics");
    const data = { passengers: 2, bags: 2, currency: "EUR" as const, address: "PRIVATE_ADDRESS", url: "PRIVATE_BOOKING_URL" };
    expect(a.trackTransferEvent({name:"transfer_search",data})).toBe(false);
    a.saveAnalyticsConsent("granted");
    expect(a.trackTransferEvent({name:"transfer_search",data})).toBe(true);
    expect(a.trackTransferEvent({name:"transfer_results",data:{offer_count:4,provider_count:2,failed_provider_count:1}})).toBe(true);
    expect(a.trackTransferEvent({name:"provider_click",data:{provider:"transferise",vehicle_category:"minivan",currency:"EUR"}})).toBe(true);
    expect(a.trackTransferEvent({name:"provider_click",data:{provider:"transferise",vehicle_category:"PRIVATE_ADDRESS",currency:"EUR"}})).toBe(false);
    expect(a.trackTransferEvent({name:"filter_used",data:{filter_type:"price"}})).toBe(true);
    expect(a.trackTransferEvent({name:"refresh_prices"})).toBe(true);
    const events = commands().filter(c=>c[0]==="event");
    expect(events.map(c=>c[1])).toEqual(["page_view","transfer_search","transfer_results","provider_click","filter_used","refresh_prices"]);
    expect(JSON.stringify(events)).not.toMatch(/PRIVATE_ADDRESS|PRIVATE_BOOKING_URL/);
    const search = events.find(c => c[1] === "transfer_search")?.[2];
    const click = events.find(c => c[1] === "provider_click")?.[2];
    expect(search).toMatchObject({ search_currency: "EUR", passengers: 2, bags: 2 });
    expect(click).toMatchObject({ search_currency: "EUR", provider: "transferise", vehicle_category: "minivan" });
    expect(search).not.toHaveProperty("currency");
    expect(click).not.toHaveProperty("currency");
    a.saveAnalyticsConsent("denied");
    expect(a.trackTransferEvent({name:"refresh_prices"})).toBe(false);
    expect(commands().filter(c=>c[0]==="event")).toEqual(events);
  });
});
