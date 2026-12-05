import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const storage = new Map<string,string>();
const fakeWindow = {
  location: { origin: "https://www.airportridefinder.com", href: "https://www.airportridefinder.com/search?fromq=PRIVATE_ADDRESS" },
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
