import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ navigate: vi.fn(), search: vi.fn(), catalog: vi.fn(), zone:vi.fn() }));
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => mocks.navigate }));
vi.mock("@/search/global-location.functions",()=>({resolveGlobalPickupTimeZone:mocks.zone}));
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
  mocks.zone.mockResolvedValue({kind:"ok",zone:"Europe/Istanbul"});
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
    expect(pickup).toHaveValue(LIVE_FROM.label);
    expect(destination).toHaveValue(LIVE_TO.label);
    expect(screen.queryByText(/^Selected:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Pickup times are local/)).not.toBeInTheDocument();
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
  it("automatically looks up a selected airport, keeps local time, and never shows a zone selector",async()=>{
    const from={...LIVE_FROM,id:"ourairports|1",timeZone:null,global:{source:"ourairports" as const,countryCode:"tr",coords:{lat:36.9,lng:30.8},precision:"airport_reference"}};
    const to={...LIVE_TO,id:"geoapify|hotel",global:{source:"geoapify" as const,countryCode:"tr",coords:{lat:36.85,lng:30.7},precision:"point"}};
    render(<LiveSearchForm availability={{...availability,globalLocationPreview:true,globalLocationQuotes:true}} selected={{from,to}}/>);
    expect(screen.queryByText("Choose the time zone at pickup")).not.toBeInTheDocument();
    expect(screen.getByTestId("location-attribution").previousElementSibling?.tagName).toBe("FIELDSET");
    expect(screen.getByRole("button",{name:"Search transfers"})).toBeDisabled();
    await waitFor(()=>expect(screen.getByRole("button",{name:"Search transfers"})).toBeEnabled());
    expect(mocks.zone).toHaveBeenCalledOnce();
    expect(mocks.zone).toHaveBeenCalledWith({data:{id:from.id,query:from.searchQuery,mode:"autocomplete"}});
    fireEvent.click(screen.getByRole("button",{name:"Search transfers"}));
    await waitFor(()=>expect(mocks.navigate).toHaveBeenCalledOnce());
    const id=mocks.navigate.mock.calls[0]?.[0].search.r;
    expect(takeGlobalSearch(id)).toMatchObject({tz:"Europe/Istanbul",time:"14:00"});
  });
  it("ignores stale timezone lookups when swapping pickup and destination",async()=>{
    const from={...LIVE_FROM,id:"ourairports|1",timeZone:null,global:{source:"ourairports" as const,countryCode:"tr",coords:{lat:36.9,lng:30.8},precision:"airport_reference"}};
    const to={...LIVE_TO,id:"ourairports|2",name:"Heathrow",label:"Heathrow",timeZone:null,global:{source:"ourairports" as const,countryCode:"gb",coords:{lat:51.47,lng:-0.45},precision:"airport_reference"}};
    let old!:(x:{kind:string;zone:string})=>void;
    mocks.zone.mockReturnValueOnce(new Promise(resolve=>{old=resolve;})).mockResolvedValueOnce({kind:"ok",zone:"Europe/London"});
    render(<LiveSearchForm availability={{...availability,globalLocationPreview:true,globalLocationQuotes:true}} selected={{from,to}}/>);
    fireEvent.click(screen.getByRole("button",{name:"Swap pickup and destination"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Search transfers"})).toBeEnabled());
    await act(async()=>{old({kind:"ok",zone:"Europe/Istanbul"});});
    expect(screen.getByRole("button",{name:"Search transfers"})).toBeEnabled();
    expect(screen.queryByText(/Pickup times are local/)).not.toBeInTheDocument();
    expect(mocks.zone).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button",{name:"Search transfers"}));
    await waitFor(()=>expect(mocks.navigate).toHaveBeenCalledOnce());
    expect(takeGlobalSearch(mocks.navigate.mock.calls[0]?.[0].search.r)).toMatchObject({from:to.id,tz:"Europe/London",time:"14:00"});
  });
  it("blocks unknown timezone and permits explicit retry, without guessing",async()=>{
    const from={...LIVE_FROM,id:"ourairports|1",timeZone:null,global:{source:"ourairports" as const,countryCode:"tr",coords:{lat:36.9,lng:30.8},precision:"airport_reference"}};
    mocks.zone.mockResolvedValueOnce({kind:"error"}).mockResolvedValueOnce({kind:"ok",zone:"Europe/Istanbul"});
    render(<LiveSearchForm availability={{...availability,globalLocationPreview:true,globalLocationQuotes:true}} selected={{from,to:LIVE_TO}}/>);
    const retry=await screen.findByRole("button",{name:"Try again"});
    expect(screen.getByRole("button",{name:"Search transfers"})).toBeDisabled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Search transfers"})).toBeEnabled());
    expect(screen.getByRole("button",{name:"Search transfers"})).toBeEnabled();
    expect(mocks.zone).toHaveBeenCalledTimes(2);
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
