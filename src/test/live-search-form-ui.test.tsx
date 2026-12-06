import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), search: vi.fn(), catalog: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("@/search/live-locations", () => ({
  searchLiveLocations: mocks.search,
  loadLiveAlpsCatalog: mocks.catalog,
}));
import {peekGlobalSearch,takeGlobalSearch} from "@/search/global-search-intent";
import { LiveSearchForm } from "@/components/live/LiveSearchForm";
import { LIVE_FROM, LIVE_TO } from "./live-fixtures";
const availability = {
  enabled: true,
  providers: ["transferise", "alps2alps"] as ("transferise" | "alps2alps")[],
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.catalog.mockResolvedValue({ status: "ok" });
  mocks.navigate.mockResolvedValue(undefined);
  mocks.search.mockImplementation(async (q: string) => ({
    kind: "ok",
    places: q.startsWith("Ant") ? [LIVE_FROM] : q.startsWith("Rix") ? [LIVE_TO] : [],
  }));
});
afterEach(cleanup);

describe("Public airport transfer search form", () => {
  it("requires actual suggestions, invalidates edited locations and navigates with verified IDs only on submit", async () => {
    render(<LiveSearchForm availability={availability} />);
    const pickup = screen.getByRole("combobox", { name: "Pickup location" });
    const destination = screen.getByRole("combobox", { name: "Destination" });
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.search).not.toHaveBeenCalled();
    fireEvent.focus(pickup);
    expect(mocks.catalog).toHaveBeenCalledOnce();
    fireEvent.change(pickup, { target: { value: "Ant" } });
    fireEvent.click(await screen.findByRole("option", { name: /Antalya Airport/ }));
    fireEvent.focus(destination);
    fireEvent.change(destination, { target: { value: "Rix" } });
    fireEvent.click(await screen.findByRole("option", { name: /Rixos Downtown/ }));
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Search transfers" }));
    await waitFor(() => expect(mocks.navigate).toHaveBeenCalledOnce());
    expect(mocks.navigate).toHaveBeenCalledWith({
      to: "/search",
      search: expect.objectContaining({
        from: LIVE_FROM.id,
        to: LIVE_TO.id,
        fromq: "Antalya",
        toq: "Rixos",
        pax: 2,
        bags: 2,
        currency: "EUR",
        tz: "Europe/Istanbul",
      }),
    });
    fireEvent.focus(destination);
    fireEvent.change(destination, { target: { value: "Unknown free text" } });
    expect(screen.getByRole("button", { name: "Search transfers" })).toBeDisabled();
  });
  it("keeps global address and route details out of navigation URLs",async()=>{
    const from={...LIVE_FROM,id:"ourairports|1",global:{source:"ourairports" as const,countryCode:"tr",coords:{lat:36.9,lng:30.8},precision:"airport_reference"}};
    const to={...LIVE_TO,id:"geoapify|private",searchQuery:"Private address",global:{source:"geoapify" as const,countryCode:"tr",coords:{lat:36.85,lng:30.7},precision:"point"}};
    render(<LiveSearchForm availability={{...availability,globalLocationPreview:true,globalLocationQuotes:true}} selected={{from,to}}/>);
    fireEvent.click(screen.getByRole("button",{name:"Search transfers"}));
    await waitFor(()=>expect(mocks.navigate).toHaveBeenCalledOnce());
    const params=mocks.navigate.mock.calls[0]?.[0].search;
    expect(Object.keys(params)).toEqual(["r"]);
    expect(peekGlobalSearch(params.r)?.toq).toBe("Private address");
    expect(takeGlobalSearch(params.r)?.from).toBe(from.id);
    expect(takeGlobalSearch(params.r)).toBeNull();
  });
  it("does not warm the Alps catalog for a Transferise-only search", () => {
    render(<LiveSearchForm availability={{ enabled: true, providers: ["transferise"] }} />);
    fireEvent.focus(screen.getByRole("combobox", { name: "Pickup location" }));
    expect(mocks.catalog).not.toHaveBeenCalled();
  });
  it("never starts a provider search when public launch is disabled", () => {
    render(<LiveSearchForm availability={{ enabled: false, providers: [] }} />);
    expect(screen.getByRole("combobox", { name: "Pickup location" })).toBeDisabled();
    expect(mocks.catalog).not.toHaveBeenCalled();
    expect(mocks.search).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Live search is being prepared");
  });
});
