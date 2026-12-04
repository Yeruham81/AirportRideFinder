import { webcrypto } from "node:crypto";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, createMemoryHistory, RouterProvider } from "@tanstack/react-router";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  quote: vi.fn(),
  alps: vi.fn(),
  search: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  HeadContent: () => null,
  Scripts: () => null,
}));
vi.mock("@/search/live-transferise.functions", () => ({
  getLiveSearchAvailability: async () => ({
    enabled: true,
    providers: ["transferise", "alps2alps"],
  }),
  searchLiveTransferise: mocks.quote,
}));
vi.mock("@/search/live-locations", () => ({
  searchLiveLocations: mocks.search,
  resolveLiveSelection: mocks.resolve,
  loadLiveAlpsCatalog: async () => ({ status: "ok" }),
}));
vi.mock("@/providers/alps2alps/public-quote", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/alps2alps/public-quote")>()),
  fetchAlpsPublicQuote: mocks.alps,
}));
import { buildAlpsPublicQuoteUrl } from "@/providers/alps2alps/public-quote";
import { routeTree } from "@/routeTree.gen";
import { LIVE_FROM, LIVE_TO } from "./live-fixtures";

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.clearAllMocks();
  mocks.search.mockImplementation(async (query: string) => ({
    kind: "ok",
    places: query.startsWith("Ant") ? [LIVE_FROM] : query.startsWith("Rix") ? [LIVE_TO] : [],
  }));
  mocks.resolve.mockImplementation(async (id: string) =>
    id === LIVE_FROM.id ? LIVE_FROM : id === LIVE_TO.id ? LIVE_TO : null,
  );
  mocks.quote.mockImplementation(async () => ({
    kind: "ok",
    retrievedAt: new Date().toISOString(),
    bookingUrl: "https://transferise.com/search?ref=p4",
    offers: [
      {
        id: "60",
        name: "Economy Standard Sedan",
        price: { currency: "EUR", minor: 3000 },
        maxPassengers: 3,
        maxLuggage: 2,
      },
    ],
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Public homepage to real-data comparison", () => {
  it("submits canonical locations, queries only on committed searches and keeps filtering local", async () => {
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/"] }),
      context: { queryClient: new QueryClient() },
    });
    await router.load();
    render(<RouterProvider router={router} />);
    const pickup = await screen.findByRole("combobox", { name: "Pickup location" });
    fireEvent.focus(pickup);
    fireEvent.change(pickup, { target: { value: "Ant" } });
    fireEvent.click(await screen.findByRole("option", { name: /Antalya Airport/ }));
    const destination = screen.getByRole("combobox", { name: "Destination" });
    fireEvent.focus(destination);
    fireEvent.change(destination, { target: { value: "Rix" } });
    fireEvent.click(await screen.findByRole("option", { name: /Rixos Downtown/ }));
    expect(mocks.quote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search transfers" }));
    await screen.findByRole("heading", { name: "1 offer" });
    expect(mocks.quote).toHaveBeenCalledOnce();
    expect(mocks.alps).not.toHaveBeenCalled();
    expect(router.state.location.search).toMatchObject({
      from: LIVE_FROM.id,
      to: LIVE_TO.id,
      bags: 2,
      currency: "EUR",
    });
    // Booking links resolve asynchronously after offer rows have rendered.
    // Wait for the actual verified link instead of assuming the heading and
    // link are committed in the same React render.
    expect(await screen.findByRole("link", { name: "Continue to Transferise" })).toHaveAttribute(
      "href",
      "https://transferise.com/search?ref=p4",
    );
    fireEvent.change(screen.getByLabelText("Sort offers"), { target: { value: "price_desc" } });
    await waitFor(() => expect(router.state.location.search).toHaveProperty("sort", "price_desc"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(mocks.quote).toHaveBeenCalledOnce();
    expect(
      screen.queryByText(/sample results|demonstration preview|fictional provider/i),
    ).not.toBeInTheDocument();
    const date = screen.getByLabelText("Pickup date");
    fireEvent.change(date, { target: { value: "2031-01-16" } });
    expect(screen.queryByRole("link", { name: "Continue to Transferise" })).not.toBeInTheDocument();
    expect(
      screen.getByText("Submit your updated search to retrieve matching prices."),
    ).toBeInTheDocument();
  });
  it("combines two proven providers and preserves the Alps vehicle referral when filtering", async () => {
    const from = {
      ...LIVE_FROM,
      id: "transferise|airport:2",
      name: "Geneva Airport",
      label: "Geneva Airport, Switzerland",
      timeZone: "Europe/Zurich",
      searchQuery: "Geneva",
      refs: {
        transferise: { id: "airport:2", query: "Geneva" },
        alps2alps: { id: "airport-1", query: "Geneva" },
      },
    };
    const to = {
      ...LIVE_TO,
      id: "transferise|city:10",
      name: "Chamonix",
      label: "Chamonix, France",
      kind: "city",
      searchQuery: "Chamonix",
      refs: {
        transferise: { id: "city:10", query: "Chamonix" },
        alps2alps: { id: "resort-11", query: "Chamonix" },
      },
    };
    mocks.resolve.mockImplementation(async (id: string) =>
      id === from.id ? from : id === to.id ? to : null,
    );
    mocks.alps.mockImplementation(async (query) => {
      const params = new URL(buildAlpsPublicQuoteUrl(query, "winter")).searchParams;
      // Capture once: the referral validator rejects a lifetime over 60 seconds.
      const quotedAt = Date.now();
      return {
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
            bookingUrl: `https://booking.alps2alps.com/booking/quick-checkout?${params}&vehicle=10`,
            quotedAt,
            expiresAt: quotedAt + 60_000,
          },
        ],
      };
    });
    const params = new URLSearchParams({
      from: from.id,
      to: to.id,
      fromq: "Geneva",
      toq: "Chamonix",
      date: "2026-12-13",
      time: "14:00",
      tz: "Europe/Zurich",
      pax: "2",
      bags: "2",
      currency: "EUR",
    });
    const router = createRouter({
      routeTree,
      history: createMemoryHistory({ initialEntries: ["/search?" + params] }),
      context: { queryClient: new QueryClient() },
    });
    await router.load();
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "2 offers" });
    expect(screen.getAllByTestId("live-offer")).toHaveLength(2);
    const link = await screen.findByRole("link", { name: "Continue to Alps2Alps" });
    expect(new URL(link.getAttribute("href")!).searchParams.get("pc")).toBe("AIRPORTRIDEFINDER");
    expect(new URL(link.getAttribute("href")!).searchParams.get("vehicle")).toBe("10");
    expect(screen.getByText("2 suitcases confirmed")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Provider", { selector: "select" }), {
      target: { value: "alps2alps" },
    });
    await waitFor(() => expect(screen.getAllByTestId("live-offer")).toHaveLength(1));
    expect(mocks.alps).toHaveBeenCalledOnce();
    expect(mocks.quote).toHaveBeenCalledOnce();
  });
});
