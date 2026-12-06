import { describe, expect, it } from "vitest";
import { createAirportCatalog } from "@/search/airport-catalog";
const rows = [
  [1,"LHR","London Heathrow Airport","London","gb",51.47,-0.45,0,1],
  [2,"LGW","London Gatwick Airport","London","gb",51.15,-0.18,0,1],
  [3,"GVA","Genève Aéroport","Geneva","ch",46.24,6.11,0,1],
  [4,"BKK","Suvarnabhumi Airport","Bangkok","th",13.69,100.75,0,1],
  [5,"ABC","Example Airport","Example","us",42,-80,2,0],
  [6,"ABC","Another Airport","Example","ca",44,-79,1,1],
];
describe("local airport catalogue", () => {
  it("prioritizes exact IATA, matches accents, city and multiple tokens", () => {
    const c = createAirportCatalog(rows);
    expect(c.search("lhr")[0]?.iata).toBe("LHR");
    expect(c.search("geneve")[0]?.iata).toBe("GVA");
    expect(c.search("Bangkok")[0]?.iata).toBe("BKK");
    expect(c.search("Heathrow London")[0]?.iata).toBe("LHR");
    expect(c.search("London").map(x => x.iata)).toEqual(["LGW","LHR"]);
  });
  it("retains ambiguous IATA codes, and country preference is not a filter", () => {
    const c = createAirportCatalog(rows);
    expect(c.search("ABC", "ca").map(x => x.countryCode)).toEqual(["ca","us"]);
    expect(c.search("LHR", "th")[0]?.iata).toBe("LHR");
  });
  it("resolves only real catalogue IDs and never invents a time zone or terminal", () => {
    const c = createAirportCatalog(rows);
    expect(c.resolve("ourairports|1")).toMatchObject({
      iata:"LHR", coords:{lat:51.47,lng:-0.45},timeZone:null,precision:"airport_reference",
    });
    expect(c.resolve("ourairports|999")).toBeNull();
    expect(c.search("a")).toEqual([]);
    expect(c.search("London", "gb", 1)).toHaveLength(1);
  });
  it("rejects malformed, duplicate and out-of-range records", () => {
    expect(() => createAirportCatalog([...rows, rows[0]])).toThrow();
    expect(() => createAirportCatalog([[1,"ABC","Bad","","gb",100,1,0,1]])).toThrow();
    expect(() => createAirportCatalog([[1,"ABC","Bad","","gb",1,1,4,0]])).toThrow();
  });
});
