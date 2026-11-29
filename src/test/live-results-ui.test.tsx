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
        expiresAt: Date.now() + 300_000,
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
    const links = await screen.findAllByRole("link", { name: "Continue to Transferise" });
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
    expect(screen.getByRole("link", { name: "Continue to Transferise" })).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(300_001);
    });
    expect(screen.queryByRole("link", { name: "Continue to Transferise" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh price" }));
    expect(refresh).toHaveBeenCalledOnce();
  });
});
