import { render, screen, cleanup, act, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TransferisePreviewResults } from "@/components/transferise/TransferisePreviewResults";
import type { TransferisePreviewOffer } from "@/providers/transferise/preview";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const offers: TransferisePreviewOffer[] = [
  {
    id: "2",
    name: "VIP Van",
    type: "private",
    price: { currency: "EUR", minor: 6000 },
    maxPassengers: 7,
    maxLuggage: null,
    paymentMethods: [],
  },
  {
    id: "1",
    name: "Standard Sedan",
    type: "private",
    price: { currency: "EUR", minor: 2504 },
    maxPassengers: 3,
    maxLuggage: 2,
    paymentMethods: [],
  },
];
describe("Transferise preview result cards", () => {
  it("shows actual prices, a consistent count, verified capacities and the intact sandbox link", () => {
    const link = "https://transferise.com/search?test=1&ref=p12";
    render(<TransferisePreviewResults offers={offers} bookingUrl={link} />);
    expect(screen.getByText("2 vehicle options")).toBeInTheDocument();
    expect(screen.getByText("€25.04")).toBeInTheDocument();
    expect(screen.getByText(/Up to 3 passengers/)).toBeInTheDocument();
    expect(screen.getByText(/2 bags/)).toBeInTheDocument();
    expect(screen.getAllByRole("heading", { level: 3 }).map((node) => node.textContent)).toEqual([
      "Standard Sedan",
      "VIP Van",
    ]);
    expect(screen.getByRole("link", { name: "Open sandbox booking page" })).toHaveAttribute(
      "href",
      link,
    );
  });
  it("offers no checkout link when sandbox status could not be verified", () => {
    render(<TransferisePreviewResults offers={offers} bookingUrl={null} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("No verified sandbox booking link");
  });
});

describe("Transferise production referral cards", () => {
  it("uses the central resolver, preserves partner tracking and expires the local referral", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
    const link = "https://transferise.com/search?from=airport%3A1&to=hotel%3A811&ref=p4";
    render(
      <TransferisePreviewResults
        offers={offers}
        bookingUrl={link}
        environment="production"
        retrievedAt={new Date().toISOString()}
      />,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole("link", { name: "Continue to Transferise" })).toHaveAttribute(
      "href",
      link,
    );
    expect(screen.queryByText("Open sandbox booking page")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(5 * 60_000);
    });
    expect(screen.getByRole("link", { name: "Continue to Transferise" })).toHaveAttribute("href", link);
    act(() => {
      vi.advanceTimersByTime(10 * 60_000 - 1);
    });
    expect(screen.getByRole("link", { name: "Continue to Transferise" })).toHaveAttribute("href", link);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Refresh prices");
  });
  it("retains valid prices but disables an untracked live referral", async () => {
    render(
      <TransferisePreviewResults
        offers={offers}
        bookingUrl="https://transferise.com/search?ref=p12"
        environment="production"
        retrievedAt={new Date().toISOString()}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent("No verified Transferise partner link"),
    );
    expect(screen.getByText("€25.04")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
