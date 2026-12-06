import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveResults } from "@/components/live/LiveResults";
import { buildLiveViewModel, parseLiveFilters } from "@/search/live-view-model";
import { LIVE_OFFER, LIVE_REQUEST } from "./live-fixtures";
const response = () => ({
  request: LIVE_REQUEST,
  results: [
    {
      providerId: "transferise" as const,
      status: "ok" as const,
      offers: Array.from({ length: 5 }, (_, i) => ({
        ...LIVE_OFFER,
        id: `vehicle-${i}`,
        vehicleLabel: `Real vehicle ${i}`,
        price: { currency: "EUR", minor: 3000 + i * 500 },
        quotedAt: Date.now(),
        expiresAt: Date.now() + 900_000,
      })),
    },
  ],
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Public live results", () => {
  it("shows three real offers per category with expansion, unchanged partner links and no sample claims", async () => {
    const onChange = vi.fn(),
      onRefresh = vi.fn();
    render(
      <LiveResults
        vm={buildLiveViewModel(response(), parseLiveFilters({}))}
        onChange={onChange}
        onRefresh={onRefresh}
      />,
    );
    expect(screen.getAllByTestId("live-offer")).toHaveLength(3);
    expect(screen.getByRole("heading", { name: "5 offers" })).toBeInTheDocument();
    const links = await screen.findAllByRole("link", { name: "Book on Transferise" });
    expect(links[0]).toHaveAttribute("href", LIVE_OFFER.bookingUrl);
    expect(links[0]).toHaveAttribute("rel", "sponsored noopener noreferrer");
    expect(
      screen.queryByText(/fictional|sample results|demonstration preview/i),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Show 2 more/ }));
    expect(screen.getAllByTestId("live-offer")).toHaveLength(5);
    fireEvent.change(screen.getByLabelText("Sort offers"), { target: { value: "price_desc" } });
    expect(onChange).toHaveBeenCalledWith({ sort: "price_desc" });
    expect(onRefresh).not.toHaveBeenCalled();
  });
  it("renders From prices inline, counts all offers together and preserves capacity uncertainty",async()=>{
    const r={...response(),startingPrices:{status:"ok" as const,offers:[{type:"economy",label:"Economy",category:"economy_sedan" as const,price:{currency:"EUR",minor:1500},priceSource:"min" as const}]}};
    const vm=buildLiveViewModel(r,parseLiveFilters({}));
    const {rerender}=render(<LiveResults vm={vm} onChange={vi.fn()} onRefresh={vi.fn()}/>);
    expect(screen.getByRole("heading",{name:"6 offers"})).toBeInTheDocument();
    expect(screen.queryByLabelText("Provider responses")).not.toBeInTheDocument();
    expect(screen.queryByText(/starting prices|Choose your vehicle|Enter trip details|From prices are filtered/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link",{name:"Back to top"})).toHaveAttribute("href","#live-results-top");
    expect(screen.getByTestId("gettransfer-starting-price")).toHaveTextContent("From €15");
    expect(screen.getByTestId("gettransfer-starting-price")).toHaveTextContent("Passenger capacity not confirmed");
    expect(screen.getByTestId("gettransfer-starting-price")).toHaveTextContent("Luggage capacity not confirmed");
    expect(screen.getByRole("link",{name:"Book on GetTransfer"})).toHaveAttribute("href","https://gettransfer.tpk.lv/plVWB2Uz");
    expect(document.querySelector("#live-economy_sedan article")).toHaveAttribute("data-provider","gettransfer");
    expect(screen.getAllByTestId("live-offer")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button",{name:"Show 3 more economy car offers"}));
    expect(screen.getAllByTestId("live-offer")).toHaveLength(5);
    rerender(<LiveResults vm={buildLiveViewModel(r,parseLiveFilters({minpax:1}))} onChange={vi.fn()} onRefresh={vi.fn()}/>);
    expect(screen.queryByTestId("gettransfer-starting-price")).not.toBeInTheDocument();
    rerender(<LiveResults vm={buildLiveViewModel({...r,results:[]},parseLiveFilters({provider:"gettransfer"}))} onChange={vi.fn()} onRefresh={vi.fn()}/>);
    expect(screen.queryByText("No offers for this journey")).not.toBeInTheDocument();
    expect(screen.getByTestId("gettransfer-starting-price")).toBeInTheDocument();
  });
  it("requires refresh after local expiry and never opens a stale supplier link", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2031-01-01T12:00:00Z"));
    const result = response();
    result.results[0]!.offers = result.results[0]!.offers.slice(0, 1);
    const refresh = vi.fn();
    render(
      <LiveResults
        vm={buildLiveViewModel(result, parseLiveFilters({}))}
        onChange={vi.fn()}
        onRefresh={refresh}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole("link", { name: "Book on Transferise" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(900_001);
    });
    expect(screen.queryByRole("link", { name: "Book on Transferise" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Update offers" }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
