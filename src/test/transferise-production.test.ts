import { afterEach, describe, expect, it, vi } from "vitest";
import {
  isTransferiseProductionKey,
  safeTransferiseProductionLink,
  TRANSFERISE_QUOTE_MAX_AGE_MS,
} from "@/providers/transferise/production";
import { parseTransferiseQuote } from "@/providers/transferise/preview";
import {
  searchTransferisePlacesProduction,
  searchTransferiseSelectedProduction,
} from "@/providers/transferise/production-client.server";
import { searchTransferiseSelectedSandbox } from "@/providers/transferise/sandbox-client.server";
import { resolveBookingLink } from "@/redirect/redirect";
import type { TransferiseSelectedSearchInput } from "@/providers/transferise/locations";

const KEY = "tfx_fake_production_key_for_tests_only";
const NOW = new Date("2026-11-29T10:00:00Z");
const INPUT: TransferiseSelectedSearchInput = {
  from: { id: "airport:1", query: "Antalya" },
  to: { id: "hotel:811", query: "Rixos" },
  date: "2026-12-13",
  time: "14:00",
  passengers: 2,
  currency: "EUR",
  pickupTimeZone: "Europe/Istanbul",
};
const AIRPORT = {
  ok: true,
  results: [{ id: "airport:1", kind: "airport", name: "Antalya Airport", iata: "AYT" }],
};
const HOTEL = {
  ok: true,
  results: [{ id: "hotel:811", kind: "hotel", name: "Rixos Downtown Antalya Hotel" }],
};
const LINK =
  "https://transferise.com/search?from=airport%3A1&to=hotel%3A811&date=2026-12-13&time=14%3A00&passengers=2&currency=EUR&ref=p4&utm_source=partner&utm_content=api";
const QUOTE = {
  ok: true,
  test: false,
  date: INPUT.date,
  time: INPUT.time,
  passengers: 2,
  vehicles: [
    {
      id: 60,
      name: "Sedan",
      pricing: "per_vehicle",
      max_passengers: 3,
      price: 25.04,
      currency: "EUR",
    },
  ],
  booking_url: LINK,
};
const responses = (quote: unknown = QUOTE) =>
  vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(AIRPORT))
    .mockResolvedValueOnce(Response.json(HOTEL))
    .mockResolvedValueOnce(Response.json(quote));

afterEach(() => vi.useRealTimers());

describe("Transferise production quote/referral boundary", () => {
  it("rejects sandbox, missing and malformed credentials before any request, and keeps sandbox isolation", async () => {
    const f = vi.fn<typeof fetch>();
    for (const key of [undefined, "", "tfx_", "tfx_test_sandbox", "tfx_broken\nheader"]) {
      expect(isTransferiseProductionKey(key)).toBe(false);
      expect(
        await searchTransferiseSelectedProduction(INPUT, { key, fetchImpl: f, now: NOW }),
      ).toEqual({ kind: "error", code: "invalid_production_key" });
      expect(await searchTransferisePlacesProduction("Antalya", { key, fetchImpl: f })).toEqual({
        kind: "error",
        code: "invalid_production_key",
      });
    }
    expect(
      await searchTransferiseSelectedSandbox(INPUT, { key: KEY, fetchImpl: f, now: NOW }),
    ).toEqual({ kind: "error", code: "invalid_sandbox_key" });
    expect(f).not.toHaveBeenCalled();
  });

  it("revalidates selected IDs, uses only places/quote GETs and preserves the price and partner URL", async () => {
    const f = responses();
    const result = await searchTransferiseSelectedProduction(INPUT, {
      key: KEY,
      fetchImpl: f,
      now: NOW,
    });
    expect(result).toMatchObject({
      kind: "ok",
      bookingUrl: LINK,
      offers: [{ price: { currency: "EUR", minor: 2504 } }],
    });
    expect(f.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("action"))).toEqual([
      "places",
      "places",
      "quote",
    ]);
    for (const [url, init] of f.mock.calls) {
      expect(new URL(String(url)).origin + new URL(String(url)).pathname).toBe(
        "https://transferise.com/api/widget.php",
      );
      expect(init).toMatchObject({
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        headers: { "X-Api-Key": KEY },
      });
      expect(String(url)).not.toContain(KEY);
    }
    const params = new URL(String(f.mock.calls[2]![0])).searchParams;
    for (const [name, value] of Object.entries({
      from: INPUT.from.id,
      to: INPUT.to.id,
      date: INPUT.date,
      time: INPUT.time,
      passengers: "2",
      currency: "EUR",
    }))
      expect(params.get(name)).toBe(value);
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  it("requires explicitly live quotes and never converts sandbox/unknown responses into production results", async () => {
    for (const test of [true, undefined, "false", 0]) {
      const f = responses({ ...QUOTE, test });
      expect(
        await searchTransferiseSelectedProduction(INPUT, { key: KEY, fetchImpl: f, now: NOW }),
      ).toMatchObject({ kind: "error", code: "environment_mismatch" });
    }
    expect(parseTransferiseQuote(QUOTE, INPUT)).toMatchObject({ kind: "ok", bookingUrl: null });
  });

  it("disables links with missing/wrong/ambiguous attribution, test flags or foreign destinations without inventing a URL", () => {
    for (const link of [
      LINK.replace("ref=p4", "ref=p12"),
      LINK.replace("ref=p4", "x=p4"),
      LINK + "&ref=p4",
      LINK + "&test=1",
      LINK + "&sandbox=1",
      LINK + "&api_key=sensitive",
      LINK + "&access_token=sensitive",
      LINK.replace("https://", "http://"),
      LINK.replace("transferise.com", "transferise.com.evil.test"),
      LINK.replace("https://", "https://user:password@"),
      LINK.replace("/search?", "/checkout?"),
      "javascript:alert(1)",
    ]) {
      expect(safeTransferiseProductionLink(link)).toBeNull();
      expect(
        parseTransferiseQuote({ ...QUOTE, booking_url: link }, INPUT, "production"),
      ).toMatchObject({ kind: "ok", offers: [{ price: { minor: 2504 } }], bookingUrl: null });
    }
    expect(safeTransferiseProductionLink(LINK)).toBe(LINK);
  });

  it("does not serialize reflected keys or leak HTTP error bodies, and never follows redirects", async () => {
    const reflected = responses({ ...QUOTE, vehicles: [{ ...QUOTE.vehicles[0], name: KEY }] });
    const result = await searchTransferiseSelectedProduction(INPUT, {
      key: KEY,
      fetchImpl: reflected,
      now: NOW,
    });
    expect(result).toMatchObject({ kind: "error", code: "malformed_response" });
    expect(JSON.stringify(result)).not.toContain(KEY);
    const encoded = responses({
      ...QUOTE,
      booking_url:
        LINK + "&debug=" + [...KEY].map((c) => "%" + c.charCodeAt(0).toString(16)).join(""),
    });
    expect(
      await searchTransferiseSelectedProduction(INPUT, { key: KEY, fetchImpl: encoded, now: NOW }),
    ).toMatchObject({ kind: "error", code: "malformed_response" });
    for (const [status, code] of [
      [302, "redirect_blocked"],
      [403, "forbidden"],
      [429, "rate_limited"],
    ] as const) {
      const f = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json({ error: KEY, message: KEY }, { status }));
      const error = await searchTransferiseSelectedProduction(INPUT, {
        key: KEY,
        fetchImpl: f,
        now: NOW,
      });
      expect(error).toMatchObject({ kind: "error", code });
      expect(JSON.stringify(error)).not.toContain(KEY);
      expect(f).toHaveBeenCalledTimes(1);
    }
  });

  it("resolves the unchanged supplier URL centrally and requires a fresh local quote", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    const offer = {
      source: "transferise_live" as const,
      providerId: "transferise" as const,
      actionable: true,
      bookingUrl: LINK,
      quotedAt: NOW.getTime(),
    };
    expect(await resolveBookingLink(offer)).toMatchObject({ kind: "url", url: LINK });
    for (const quotedAt of [NaN, NOW.getTime() + 1, NOW.getTime() - TRANSFERISE_QUOTE_MAX_AGE_MS])
      expect(await resolveBookingLink({ ...offer, quotedAt })).toMatchObject({
        kind: "unavailable",
      });
    expect(
      await resolveBookingLink({ ...offer, bookingUrl: LINK.replace("p4", "p12") }),
    ).toMatchObject({ kind: "unavailable" });
  });
});
