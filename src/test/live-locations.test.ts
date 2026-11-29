import { describe, expect, it, vi } from "vitest";
vi.mock("@/search/live-transferise.functions", () => ({ getLiveTransferisePlaces: vi.fn() }));
import {
  alpsLiveLocation,
  mergeLiveLocations,
  transferiseLiveLocations,
} from "@/search/live-locations";
import { LIVE_FROM, LIVE_TO } from "./live-fixtures";

describe("Production provider location identity", () => {
  it("keeps provider IDs and original lookup text rather than substituting documented example IDs", () => {
    const [place] = transferiseLiveLocations({
      kind: "ok",
      places: [{ ...LIVE_FROM, id: "airport:123" }],
    });
    expect(place?.id).toBe("transferise|airport:123");
    expect(place?.refs.transferise).toEqual({ id: "airport:123", query: "Antalya" });
    const alps = alpsLiveLocation(
      { code: "airport-1", name: "Geneva Airport", type: "airport", country: "Switzerland" },
      "Geneva",
    );
    expect(alps.timeZone).toBe("Europe/Zurich");
    expect(alps.refs.alps2alps?.id).toBe("airport-1");
  });
  it("can read an explicit supplier country label without guessing the country from a city name", () => {
    const places = transferiseLiveLocations({
      kind: "ok",
      places: [
        {
          ...LIVE_FROM,
          id: "airport:2",
          name: "Geneva Airport",
          label: "Geneva Airport, Geneva, Switzerland",
          country: null,
        },
        {
          ...LIVE_FROM,
          id: "airport:3",
          name: "Geneva Airport",
          label: "Geneva Airport",
          country: null,
        },
      ],
    });
    expect(places[0]?.country).toBe("Switzerland");
    expect(places[1]?.country).toBeNull();
  });
  it("merges only exact unique country/kind matches and never substitutes an area for a hotel", () => {
    const geneva = { ...LIVE_FROM, name: "Geneva Airport", country: "CH", iata: "GVA" };
    const alps = alpsLiveLocation(
      { code: "airport-1", name: "Geneva Airport", type: "airport", country: "Switzerland" },
      "Geneva",
    );
    const merged = mergeLiveLocations([geneva, alps]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.refs).toHaveProperty("transferise");
    expect(merged[0]?.refs).toHaveProperty("alps2alps");
    expect(mergeLiveLocations([geneva, { ...alps, country: "France" }])).toHaveLength(2);
    expect(mergeLiveLocations([{ ...geneva, country: null }, alps])).toHaveLength(2);
    expect(mergeLiveLocations([{ ...geneva, name: "Geneva Airport Annex" }, alps])).toHaveLength(2);
    expect(mergeLiveLocations([geneva, { ...geneva, id: "another" }, alps])).toHaveLength(3);
    expect(
      mergeLiveLocations([
        { ...LIVE_TO, name: "Chamonix", country: "France" },
        alpsLiveLocation(
          { code: "resort-11", name: "Chamonix", type: "resort", country: "France" },
          "Chamonix",
        ),
      ]),
    ).toHaveLength(2);
  });
});
