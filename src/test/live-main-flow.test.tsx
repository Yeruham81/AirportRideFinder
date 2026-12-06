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
  analytics: vi.fn(),
  global:false,
  comparison:vi.fn(),
}));
vi.mock("@tanstack/react-router", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tanstack/react-router")>()),
  HeadContent: () => null,
  Scripts: () => null,
}));
vi.mock("@/lib/analytics", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/analytics")>()),
  trackTransferEvent: mocks.analytics,
}));
vi.mock("@/search/live-transferise.functions", () => ({
  getLiveSearchAvailability: async () => ({
    enabled: true,
    providers: ["transferise", "alps2alps"],
    ...(mocks.global?{globalLocationPreview:true,globalLocationQuotes:true,intuiComparison:true,getTransferStartingPrices:true}:{}),
  }),
  searchLiveTransferise: mocks.quote,
}));
vi.mock("@/search/global-selection",()=>({resolveMappedSelection:mocks.resolve}));
vi.mock("@/search/global-comparison.functions",()=>({searchGlobalComparison:mocks.comparison}));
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
import { commitGlobalSearch } from "@/search/global-search-intent";
import { requestResultsScroll } from "@/search/results-scroll";
import { defaultPickupDate } from "@/domain/time";

const scroll=vi.fn();
const originalScroll=Object.getOwnPropertyDescriptor(Element.prototype,"scrollIntoView");
beforeEach(() => {
  Object.defineProperty(Element.prototype,"scrollIntoView",{configurable:true,value:scroll});
  vi.stubGlobal("crypto", webcrypto);
  vi.clearAllMocks();
  mocks.global=false;
  mocks.analytics.mockReturnValue(true);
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
  if(originalScroll)Object.defineProperty(Element.prototype,"scrollIntoView",originalScroll);
  else Reflect.deleteProperty(Element.prototype,"scrollIntoView");
  vi.unstubAllGlobals();
});

describe("Public homepage to real-data comparison", () => {
  it("queries the new suppliers only once on an explicit private global search, not on URL restore or filtering",async()=>{
    mocks.global=true;
    const from={...LIVE_FROM,id:"ourairports|1",searchQuery:"AYT",global:{source:"ourairports" as const,countryCode:"tr",coords:{lat:36.9,lng:30.8},precision:"airport_reference"}};
    const to={...LIVE_TO,id:"geoapify|hotel",searchQuery:"Example hotel address",global:{source:"geoapify" as const,countryCode:"tr",coords:{lat:36.85,lng:30.7},precision:"point"}};
    mocks.resolve.mockImplementation(async(id:string)=>id===from.id?from:id===to.id?to:null);
    mocks.comparison.mockImplementation(async()=>{
      const quotedAt=Date.now();
      return {intui:{status:"ok",offers:[{id:"intui:test:0",providerId:"intui",vehicleLabel:"Standard sedan",category:"standard_sedan",price:{currency:"EUR",minor:4500},maxPassengers:4,maxLuggage:3,confirmedBags:2,quotedAt,expiresAt:quotedAt+900000,bookingUrl:"https://intui.tpk.lv/mock-only"}]},
        gettransfer:{status:"ok",offers:[{type:"economy",label:"Economy",category:"economy_sedan",price:{currency:"EUR",minor:1500},priceSource:"min"}]}};
    });
    const params={from:from.id,to:to.id,fromq:from.searchQuery,toq:to.searchQuery,date:defaultPickupDate("Europe/Istanbul"),time:"14:00",tz:"Europe/Istanbul",pax:2,bags:2,currency:"EUR"};
    const intent=commitGlobalSearch(params);
    requestResultsScroll(intent.r);
    expect(Object.keys(intent)).toEqual(["r"]);
    const path="/search?"+new URLSearchParams({r:intent.r!});
    const makeRouter=(url:string)=>createRouter({routeTree,history:createMemoryHistory({initialEntries:[url]}),context:{queryClient:new QueryClient()}});
    const router=makeRouter(path);
    await router.load();
    render(<RouterProvider router={router}/>);
    await screen.findByRole("heading",{name:"3 offers"});
    await waitFor(()=>expect(scroll).toHaveBeenCalledTimes(1));
    expect(scroll.mock.instances[0]).toBe(document.getElementById("live-results-top"));
    const intui=await screen.findByRole("link",{name:"Book on Intui.travel"});
    expect(intui).toHaveAttribute("href","https://intui.tpk.lv/mock-only");
    expect(screen.getByTestId("gettransfer-starting-price")).toHaveTextContent("From €15");
    expect(mocks.comparison).toHaveBeenCalledOnce();
    expect(mocks.comparison).toHaveBeenCalledWith({data:expect.objectContaining({from:{id:from.id,query:"AYT",mode:"autocomplete"},to:{id:to.id,query:to.searchQuery,mode:"autocomplete"},pickupTimeZone:"Europe/Istanbul"})});
    expect(router.state.location.search).not.toHaveProperty("fromq");
    fireEvent.change(screen.getByLabelText("Provider",{selector:"select"}),{target:{value:"intui"}});
    await screen.findByRole("heading",{name:"1 offer"});
    expect(screen.queryByTestId("gettransfer-starting-price")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Provider",{selector:"select"}),{target:{value:"gettransfer"}});
    await screen.findByRole("heading",{name:"1 offer"});
    expect(screen.getByTestId("gettransfer-starting-price")).toBeInTheDocument();
    expect(screen.queryByTestId("live-offer")).not.toBeInTheDocument();
    expect(mocks.comparison).toHaveBeenCalledOnce();
    expect(scroll).toHaveBeenCalledTimes(1);
    cleanup();
    const reloaded=makeRouter(path);
    await reloaded.load();
    render(<RouterProvider router={reloaded}/>);
    await screen.findByText("Please start a new search.");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(mocks.comparison).toHaveBeenCalledOnce();
    cleanup();
    const old=makeRouter("/search?"+new URLSearchParams(Object.fromEntries(Object.entries(params).map(([k,v])=>[k,String(v)]))));
    await old.load();
    render(<RouterProvider router={old}/>);
    await screen.findByText("Please start a new search.");
    expect(mocks.comparison).toHaveBeenCalledOnce();
    expect(mocks.quote).toHaveBeenCalledOnce();
  });
  it("shows all four suppliers together and keeps a partial failure isolated",async()=>{
    mocks.global=true;
    const from={...LIVE_FROM,id:"ourairports|2",searchQuery:"GVA",name:"Geneva Airport",timeZone:"Europe/Zurich",refs:{transferise:{id:"airport:2",query:"Geneva"},alps2alps:{id:"airport-1",query:"Geneva"}},global:{source:"ourairports" as const,countryCode:"ch",coords:{lat:46.24,lng:6.11},precision:"airport_reference"}};
    const to={...LIVE_TO,id:"geoapify|chamonix",searchQuery:"Chamonix",name:"Chamonix",kind:"city",refs:{transferise:{id:"city:10",query:"Chamonix"},alps2alps:{id:"resort-11",query:"Chamonix"}},global:{source:"geoapify" as const,countryCode:"fr",coords:{lat:45.92,lng:6.87},precision:"area"}};
    mocks.resolve.mockImplementation(async(id:string)=>id===from.id?from:id===to.id?to:null);
    mocks.alps.mockImplementation(async(query)=>{
      const params=new URL(buildAlpsPublicQuoteUrl(query,"winter")).searchParams;
      const quotedAt=Date.now();
      return {status:"ok",bagMode:"winter",offers:[{id:"vehicle-10",vehicleLabel:"Standard minivan",price:{currency:"EUR",minor:27249},maxPassengers:8,maxLuggage:0,actionable:true,bookingUrl:`https://booking.alps2alps.com/booking/quick-checkout?${params}&vehicle=10`,quotedAt,expiresAt:quotedAt+900000}]};
    });
    const gt={status:"ok",offers:[{type:"economy",label:"Economy",category:"economy_sedan",price:{currency:"EUR",minor:1500},priceSource:"min"}]};
    mocks.comparison.mockImplementationOnce(async()=>{
      const quotedAt=Date.now();
      return {intui:{status:"ok",offers:[{id:"intui:all:0",providerId:"intui",vehicleLabel:"Standard sedan",category:"standard_sedan",price:{currency:"EUR",minor:4500},maxPassengers:4,maxLuggage:3,confirmedBags:2,quotedAt,expiresAt:quotedAt+900000,bookingUrl:"https://intui.tpk.lv/mock-only"}]},gettransfer:gt};
    }).mockResolvedValueOnce({intui:{status:"error",offers:[]},gettransfer:gt});
    const params={from:from.id,to:to.id,fromq:from.searchQuery,toq:to.searchQuery,date:defaultPickupDate("Europe/Zurich"),time:"14:00",tz:"Europe/Zurich",pax:2,bags:2,currency:"EUR"};
    const intent=commitGlobalSearch(params);
    const router=createRouter({routeTree,history:createMemoryHistory({initialEntries:["/search?"+new URLSearchParams({r:intent.r!})]}),context:{queryClient:new QueryClient()}});
    await router.load();
    render(<RouterProvider router={router}/>);
    await screen.findByRole("heading",{name:"4 offers"});
    for(const name of ["Book on Transferise","Book on Alps2Alps","Book on Intui.travel","Book on GetTransfer"]){
      const link=await screen.findByRole("link",{name});
      expect(link).toHaveAttribute("rel","sponsored noopener noreferrer");
    }
    expect(mocks.comparison).toHaveBeenCalledOnce();expect(mocks.quote).toHaveBeenCalledOnce();expect(mocks.alps).toHaveBeenCalledOnce();
    cleanup();
    const next=commitGlobalSearch(params);
    const second=createRouter({routeTree,history:createMemoryHistory({initialEntries:["/search?"+new URLSearchParams({r:next.r!})]}),context:{queryClient:new QueryClient()}});
    await second.load();render(<RouterProvider router={second}/>);
    await screen.findByRole("heading",{name:"3 offers"});
    expect(screen.queryByRole("link",{name:"Book on Intui.travel"})).not.toBeInTheDocument();
    expect(screen.getByTestId("gettransfer-starting-price")).toBeInTheDocument();
    expect(screen.queryByLabelText("Provider responses")).not.toBeInTheDocument();
    expect(mocks.comparison).toHaveBeenCalledTimes(2);
  });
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
    await waitFor(()=>expect(scroll).toHaveBeenCalledTimes(1));
    expect(scroll.mock.instances[0]).toBe(document.getElementById("live-results-top"));
    expect(screen.getByRole("heading",{name:"Airport transfer offers"})).toHaveFocus();
    expect(mocks.quote).toHaveBeenCalledOnce();
    expect(mocks.alps).not.toHaveBeenCalled();
    expect(mocks.analytics.mock.calls).toEqual([
      [{name:"transfer_search",data:{passengers:2,bags:2,currency:"EUR"}}],
      [{name:"transfer_results",data:{offer_count:1,provider_count:2,failed_provider_count:0}}],
    ]);
    expect(router.state.location.search).toMatchObject({
      from: LIVE_FROM.id,
      to: LIVE_TO.id,
      bags: 2,
      currency: "EUR",
    });
    // Booking links resolve asynchronously after offer rows have rendered.
    // Wait for the actual verified link instead of assuming the heading and
    // link are committed in the same React render.
    expect(await screen.findByRole("link", { name: "Book on Transferise" })).toHaveAttribute(
      "href",
      "https://transferise.com/search?ref=p4",
    );
    const booking = screen.getByRole("link", { name: "Book on Transferise" });
    // Prevent real navigation after React's delegated click handler.
    const stopNavigation = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("click", stopNavigation, { once: true });
    fireEvent.click(booking);
    expect(mocks.analytics).toHaveBeenLastCalledWith({name:"provider_click",data:{
      provider:"transferise",vehicle_category:"economy_sedan",currency:"EUR",
    }});
    fireEvent.change(screen.getByLabelText("Sort offers"), { target: { value: "price_desc" } });
    await waitFor(() => expect(router.state.location.search).toHaveProperty("sort", "price_desc"));
    expect(mocks.analytics).toHaveBeenLastCalledWith({name:"filter_used",data:{filter_type:"sort"}});
    expect(mocks.analytics.mock.calls.filter(([e])=>e.name==="transfer_search")).toHaveLength(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(mocks.quote).toHaveBeenCalledOnce();
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(/sample results|demonstration preview|fictional provider/i),
    ).not.toBeInTheDocument();
    const date = screen.getByLabelText("Pickup date");
    fireEvent.change(date, { target: { value: "2031-01-16" } });
    expect(screen.queryByRole("link", { name: "Book on Transferise" })).not.toBeInTheDocument();
    expect(
      screen.getByText("Search again to update offers."),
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
      date: defaultPickupDate("Europe/Zurich"),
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
    const link = await screen.findByRole("link", { name: "Book on Alps2Alps" });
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

  it("expands categories, sorts and applies price and capacity filters without repeating the quote", async () => {
    const offers = [
      ...[5000, 3000, 4000, 3500, 4500].map((minor, i) => ({
        id: String(100 + i), name: "Economy Standard Sedan",
        price: { currency: "EUR", minor }, maxPassengers: 3, maxLuggage: 2,
      })),
      { id: "200", name: "Private minivan", price: { currency: "EUR", minor: 6500 }, maxPassengers: 6, maxLuggage: 5 },
      { id: "201", name: "Mercedes Sprinter", price: { currency: "EUR", minor: 8000 }, maxPassengers: 10, maxLuggage: 8 },
      { id: "202", name: "Standard sedan", price: { currency: "EUR", minor: 2000 }, maxPassengers: 3, maxLuggage: 1 },
    ];
    mocks.quote.mockImplementation(async () => ({
      kind: "ok", retrievedAt: new Date().toISOString(),
      bookingUrl: "https://transferise.com/search?ref=p4", offers,
    }));
    const router = createRouter({
      routeTree, history: createMemoryHistory({ initialEntries: ["/search?" + new URLSearchParams({
        from: LIVE_FROM.id, to: LIVE_TO.id, fromq: LIVE_FROM.searchQuery, toq: LIVE_TO.searchQuery,
        date: defaultPickupDate("Europe/Istanbul"), time: "14:00", tz: "Europe/Istanbul",
        pax: "2", bags: "2", currency: "EUR",
      })] }),
      context: { queryClient: new QueryClient() },
    });
    await router.load();
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "7 offers" });
    expect(screen.getAllByTestId("live-offer")).toHaveLength(5);
    const economy = () => Array.from(document.querySelectorAll("#live-economy_sedan [data-testid=live-offer]"));
    expect(economy()).toHaveLength(3);
    expect(economy()[0]).toHaveTextContent("€30");
    fireEvent.click(screen.getByRole("button", { name: /Show 2 more/i }));
    expect(economy()).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(economy()).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Sort offers"), { target: { value: "price_desc" } });
    await waitFor(() => expect(economy()[0]).toHaveTextContent("€50"));
    expect(economy()).toHaveLength(3);
    fireEvent.change(screen.getByLabelText("Vehicle category"), { target: { value: "minivan" } });
    await screen.findByRole("heading", { name: "1 offer" });
    expect(screen.getAllByTestId("live-offer")[0]).toHaveTextContent("Private minivan");
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await screen.findByRole("heading", { name: "7 offers" });
    fireEvent.change(screen.getByLabelText("Min. passengers"), { target: { value: "6" } });
    await screen.findByRole("heading", { name: "2 offers" });
    fireEvent.change(screen.getByLabelText("Min. bags"), { target: { value: "6" } });
    await screen.findByRole("heading", { name: "1 offer" });
    expect(screen.getAllByTestId("live-offer")[0]).toHaveTextContent("Mercedes Sprinter");
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await screen.findByRole("heading", { name: "7 offers" });
    fireEvent.change(screen.getByLabelText("Maximum price"), { target: { value: "35.00" } });
    await screen.findByRole("heading", { name: "2 offers" });
    fireEvent.change(screen.getByLabelText("Minimum price"), { target: { value: "40" } });
    await screen.findByText("Enter a valid price range with up to two decimal places.");
    expect(screen.queryByRole("link", { name: "Book on Transferise" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "No offers match your filters" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    await screen.findByRole("heading", { name: "7 offers" });
    await waitFor(() => expect(screen.getAllByRole("link", { name: "Book on Transferise" })).toHaveLength(5));
    for (const link of screen.getAllByRole("link", { name: "Book on Transferise" })) {
      expect(link).toHaveAttribute("href", "https://transferise.com/search?ref=p4");
      expect(link).toHaveAttribute("rel", "sponsored noopener noreferrer");
    }
    expect(mocks.quote).toHaveBeenCalledTimes(1);
    expect(mocks.alps).not.toHaveBeenCalled();
  });

  it("preserves one provider's results on partial failure and retries a failed search only on request", async () => {
    const from = { ...LIVE_FROM, id: "transferise|airport:2", name: "Geneva Airport",
      label: "Geneva Airport, Switzerland", timeZone: "Europe/Zurich", searchQuery: "Geneva",
      refs: { transferise: { id: "airport:2", query: "Geneva" }, alps2alps: { id: "airport-1", query: "Geneva" } } };
    const to = { ...LIVE_TO, id: "transferise|city:10", name: "Chamonix",
      label: "Chamonix, France", kind: "city", searchQuery: "Chamonix",
      refs: { transferise: { id: "city:10", query: "Chamonix" }, alps2alps: { id: "resort-11", query: "Chamonix" } } };
    mocks.resolve.mockImplementation(async (id: string) => id === from.id ? from : id === to.id ? to : null);
    mocks.alps.mockResolvedValue({ status: "timeout" });
    mocks.quote.mockResolvedValueOnce({ kind: "error", code: "unavailable" });
    const router = createRouter({
      routeTree, history: createMemoryHistory({ initialEntries: ["/search?" + new URLSearchParams({
        from: from.id, to: to.id, fromq: "Geneva", toq: "Chamonix",
        date: defaultPickupDate("Europe/Zurich"), time: "14:00", tz: "Europe/Zurich",
        pax: "2", bags: "2", currency: "EUR",
      })] }),
      context: { queryClient: new QueryClient() },
    });
    await router.load();
    render(<RouterProvider router={router} />);
    await screen.findByRole("heading", { name: "Search temporarily unavailable" });
    expect(mocks.quote).toHaveBeenCalledTimes(1);
    expect(mocks.alps).toHaveBeenCalledTimes(1);
    expect(screen.queryAllByTestId("live-offer")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await screen.findByRole("heading", { name: "1 offer" });
    expect(screen.queryByText("Some providers could not respond. Available offers are shown below.")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Provider responses")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("live-offer")).toHaveLength(1);
    expect(await screen.findByRole("link", { name: "Book on Transferise" })).toHaveAttribute("href", "https://transferise.com/search?ref=p4");
    expect(mocks.quote).toHaveBeenCalledTimes(2);
    expect(mocks.alps).toHaveBeenCalledTimes(2);
  });
});
