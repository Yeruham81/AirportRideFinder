import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  places: vi.fn(),
  search: vi.fn(),
  setCookie: vi.fn(),
}));
// Run the real handlers and validators, replacing only the framework transport.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let validate = (value: unknown) => value;
    const builder = {
      validator: (fn: typeof validate) => {
        validate = fn;
        return builder;
      },
      handler: (fn: (input: { data: unknown }) => unknown) => (input?: { data: unknown }) =>
        fn({ data: validate(input?.data) }),
    };
    return builder;
  },
}));
vi.mock("@tanstack/react-start/server", () => ({
  getCookie: (name: string) => state.cookies.get(name),
  setCookie: (name: string, value: string, options: unknown) => {
    state.cookies.set(name, value);
    state.setCookie(name, value, options);
  },
  deleteCookie: (name: string) => state.cookies.delete(name),
  setResponseHeader: vi.fn(),
}));
vi.mock("@/providers/transferise/production-client.server", () => ({
  searchTransferisePlacesProduction: state.places,
  searchTransferiseSelectedProduction: state.search,
}));
import {
  getTransferiseProductionPreviewStatus,
  getTransferiseProductionPlaces,
  unlockTransferiseProductionPreview,
  lockTransferiseProductionPreview,
  searchTransferiseProductionPreview,
} from "@/search/transferise-production-preview.functions";
import { resetPreviewLimitForTests } from "@/search/intui-preview-security";

const PASSWORD = "fake-private-password-for-handler-tests";
const KEY = "tfx_fake_live_key_for_handler_tests";
const INPUT = {
  from: { id: "airport:1", query: "Antalya" },
  to: { id: "hotel:811", query: "Rixos" },
  date: "2026-12-13",
  time: "14:00",
  passengers: 2,
  currency: "EUR" as const,
  pickupTimeZone: "Europe/Istanbul",
};
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  state.cookies.clear();
  vi.clearAllMocks();
  resetPreviewLimitForTests();
  vi.stubEnv("TRANSFERISE_PRODUCTION_PREVIEW_ENABLED", "true");
  vi.stubEnv("TRANSFERISE_PRODUCTION_API_KEY", KEY);
  vi.stubEnv("INTUI_PREVIEW_ACCESS_PASSWORD", PASSWORD);
  vi.stubEnv("INTUI_PREVIEW_SESSION_SECRET", "fake-long-session-signing-secret-for-tests-only");
  state.places.mockResolvedValue({ kind: "ok", places: [] });
  state.search.mockResolvedValue({ kind: "ok", offers: [], bookingUrl: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Transferise production server gates", () => {
  it("defaults off and never substitutes the sandbox key when live configuration is missing", async () => {
    vi.stubEnv("TRANSFERISE_PRODUCTION_PREVIEW_ENABLED", undefined);
    expect(await getTransferiseProductionPreviewStatus()).toEqual({ kind: "disabled" });
    expect(await searchTransferiseProductionPreview({ data: INPUT })).toEqual({ kind: "disabled" });
    vi.stubEnv("TRANSFERISE_PRODUCTION_PREVIEW_ENABLED", "true");
    vi.stubEnv("TRANSFERISE_PRODUCTION_API_KEY", undefined);
    vi.stubEnv("TRANSFERISE_SANDBOX_API_KEY", "tfx_test_fake");
    expect(await getTransferiseProductionPreviewStatus()).toEqual({ kind: "unconfigured" });
    expect(await getTransferiseProductionPlaces({ data: { query: "Antalya" } })).toEqual({
      kind: "error",
      code: "unconfigured",
    });
    expect(state.places).not.toHaveBeenCalled();
    expect(state.search).not.toHaveBeenCalled();
  });

  it("blocks anonymous, sandbox-cookie-only and expired sessions before provider access", async () => {
    expect(await getTransferiseProductionPlaces({ data: { query: "Antalya" } })).toMatchObject({
      kind: "error",
      code: "authentication_required",
    });
    await unlockTransferiseProductionPreview({ data: { password: PASSWORD } });
    const session = state.cookies.get("__Host-arf-transferise-production")!;
    state.cookies.clear();
    state.cookies.set("__Host-arf-transferise-sandbox", session);
    expect(await searchTransferiseProductionPreview({ data: INPUT })).toEqual({
      kind: "authentication_required",
    });
    state.cookies.set("__Host-arf-transferise-production", session);
    vi.setSystemTime(Date.now() + 31 * 60_000);
    expect(await searchTransferiseProductionPreview({ data: INPUT })).toEqual({
      kind: "authentication_required",
    });
    expect(state.places).not.toHaveBeenCalled();
    expect(state.search).not.toHaveBeenCalled();
  });

  it("unlocks with the existing password, uses the live server secret and enforces independent typing limits", async () => {
    expect(await unlockTransferiseProductionPreview({ data: { password: "wrong" } })).toEqual({
      kind: "rejected",
    });
    expect(await unlockTransferiseProductionPreview({ data: { password: PASSWORD } })).toEqual({
      kind: "authenticated",
    });
    expect(state.setCookie).toHaveBeenCalledWith(
      "__Host-arf-transferise-production",
      expect.any(String),
      expect.objectContaining({ httpOnly: true, secure: true, sameSite: "strict", path: "/" }),
    );
    for (let i = 0; i < 40; i++)
      await getTransferiseProductionPlaces({ data: { query: "Antalya" } });
    expect(await getTransferiseProductionPlaces({ data: { query: "Antalya" } })).toMatchObject({
      kind: "error",
      code: "rate_limited",
    });
    expect(await searchTransferiseProductionPreview({ data: INPUT })).toEqual({
      kind: "no_offers",
    });
    expect(state.search).toHaveBeenCalledWith(INPUT, { key: KEY });
    await lockTransferiseProductionPreview();
    expect(await getTransferiseProductionPreviewStatus()).toEqual({
      kind: "authentication_required",
    });
  });
});
