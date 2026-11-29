import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ transferise: vi.fn(), alps: vi.fn() }));
vi.mock("@/search/live-transferise.functions", () => ({
  searchLiveTransferise: mocks.transferise,
}));
vi.mock("@/providers/alps2alps/public-quote", () => ({ fetchAlpsPublicQuote: mocks.alps }));
import { getLiveAdapters as createAdapters } from "@/providers/live-registry";
import { LIVE_REQUEST } from "./live-fixtures";
const context = { searchRef: "live-test" };
const getLiveAdapters = (providers: ("transferise" | "alps2alps")[]) =>
  createAdapters(providers, { transferise: (data) => mocks.transferise({ data }) });
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.useRealTimers());

describe("Verified production adapters", () => {
  it("only includes approved providers and never falls back to demonstration adapters", async () => {
    expect(getLiveAdapters(["transferise", "alps2alps"]).map((a) => a.provider.id)).toEqual([
      "transferise",
      "alps2alps",
    ]);
    expect(getLiveAdapters(["transferise"]).every((a) => !a.provider.isFictional)).toBe(true);
    expect(await getLiveAdapters(["alps2alps"])[0]!.search(LIVE_REQUEST, context)).toMatchObject({
      status: "unsupported",
      offers: [],
    });
    expect(mocks.alps).not.toHaveBeenCalled();
  });
  it("counts all travellers, filters insufficient verified baggage and preserves original prices and tracked route links", async () => {
    const link = "https://transferise.com/search?from=airport%3A1&to=hotel%3A811&ref=p4";
    mocks.transferise.mockResolvedValue({
      kind: "ok",
      retrievedAt: "2031-01-01T12:00:00Z",
      bookingUrl: link,
      offers: [
        {
          id: "60",
          name: "Economy Standard Sedan",
          price: { currency: "EUR", minor: 3000 },
          maxPassengers: 4,
          maxLuggage: 2,
        },
        {
          id: "61",
          name: "Small",
          price: { currency: "EUR", minor: 2000 },
          maxPassengers: 4,
          maxLuggage: 1,
        },
        {
          id: "62",
          name: "Unknown bags",
          price: { currency: "EUR", minor: 2100 },
          maxPassengers: 4,
          maxLuggage: null,
        },
      ],
    });
    const response = await getLiveAdapters(["transferise"])[0]!.search(
      { ...LIVE_REQUEST, children: 1, infants: 1 },
      context,
    );
    expect(mocks.transferise).toHaveBeenCalledWith({
      data: expect.objectContaining({ passengers: 4, currency: "EUR" }),
    });
    expect(response.offers).toHaveLength(1);
    expect(response.offers[0]).toMatchObject({
      price: { minor: 3000 },
      bookingUrl: link,
      bookingScope: "route",
      category: "economy_sedan",
    });
  });
  it("refuses untracked Transferise links and never silently drops requested ski bags or seats", async () => {
    mocks.transferise.mockResolvedValue({
      kind: "ok",
      offers: [
        {
          id: "60",
          name: "Standard Sedan",
          price: { currency: "EUR", minor: 3000 },
          maxPassengers: 3,
          maxLuggage: 2,
        },
      ],
      bookingUrl: "https://transferise.com/search?ref=p12",
    });
    expect(await getLiveAdapters(["transferise"])[0]!.search(LIVE_REQUEST, context)).toMatchObject({
      status: "error",
      code: "booking_link_unavailable",
    });
    mocks.transferise.mockClear();
    expect(
      await getLiveAdapters(["transferise"])[0]!.search({ ...LIVE_REQUEST, skiBags: 1 }, context),
    ).toMatchObject({ status: "unsupported" });
    expect(mocks.transferise).not.toHaveBeenCalled();
  });
  it("treats a successful empty Transferise response as no offers, even without a booking link", async () => {
    mocks.transferise.mockResolvedValue({ kind: "ok", offers: [], bookingUrl: null });
    expect(await getLiveAdapters(["transferise"])[0]!.search(LIVE_REQUEST, context)).toMatchObject({
      status: "no_offers",
      offers: [],
    });
  });
  it("keeps the Alps browser flow and all party/bag counts, without treating winter suitcase metadata as total capacity", async () => {
    const request = {
      ...LIVE_REQUEST,
      from: { ...LIVE_REQUEST.from, refs: { alps2alps: { id: "airport-1", query: "Geneva" } } },
      to: { ...LIVE_REQUEST.to, refs: { alps2alps: { id: "resort-11", query: "Chamonix" } } },
      timeZone: "Europe/Zurich",
      children: 1,
      infants: 1,
      childSeats: 1,
      boosters: 1,
      skiBags: 2,
    };
    mocks.alps.mockResolvedValue({
      status: "ok",
      bagMode: "winter",
      offers: [
        {
          id: "vehicle-10",
          vehicleLabel: "Standard minivan",
          price: { currency: "EUR", minor: 27249 },
          maxPassengers: 8,
          maxLuggage: 0,
          actionable: true,
          bookingUrl:
            "https://booking.alps2alps.com/booking/quick-checkout?pc=AIRPORTRIDEFINDER&vehicle=10",
          quotedAt: 100,
          expiresAt: 60100,
        },
      ],
    });
    const answer = await getLiveAdapters(["alps2alps"])[0]!.search(request, context);
    expect(mocks.alps).toHaveBeenCalledWith(
      expect.objectContaining({
        passengers: 2,
        children: 1,
        infants: 1,
        childSeats: 1,
        boosters: 1,
        luggage: 2,
        skiBags: 2,
      }),
    );
    expect(answer.offers[0]).toMatchObject({
      price: { minor: 27249 },
      maxLuggage: null,
      confirmedBags: 2,
      bookingScope: "vehicle",
      category: "minivan",
    });
  });
});
