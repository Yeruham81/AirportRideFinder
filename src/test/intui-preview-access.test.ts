import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  createAdapter: vi.fn(),
  search: vi.fn(),
  header: vi.fn(),
}));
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
  setCookie: (name: string, value: string) => state.cookies.set(name, value),
  deleteCookie: (name: string) => state.cookies.delete(name),
  setResponseHeader: state.header,
}));
vi.mock("@/providers/intui/adapter.server", () => ({
  createIntuiAdapter: state.createAdapter,
}));
vi.mock("@/search/orchestrator", () => ({ searchTransfers: state.search }));

import { loadIntuiPreview, unlockIntuiPreview } from "@/search/intui-preview.functions";
import { resetPreviewLimitForTests } from "@/search/intui-preview-security";

const PASSWORD = "fake-private-password-for-intui-tests";
const EMPTY = { from: "", to: "", date: "", time: "", pax: 0, bags: 0 };
const VALID = { from: "lhr", to: "central-london", date: "2026-12-15", time: "10:05", pax: 2, bags: 1 };
const malformed: unknown[] = [
  EMPTY, {}, null, { ...VALID, pax: 0 }, { ...VALID, pax: 17 },
  { ...VALID, pax: 1.5 }, { ...VALID, pax: "2" }, { ...VALID, bags: -1 },
  { ...VALID, bags: 17 }, { ...VALID, from: "x".repeat(65) },
  { ...VALID, extra: true },
];

beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-29T10:00:00Z"));
  vi.clearAllMocks();
  state.cookies.clear();
  resetPreviewLimitForTests();
  vi.stubEnv("INTUI_PREVIEW_ENABLED", "true");
  vi.stubEnv("INTUI_LIVE_ENABLED", "true");
  vi.stubEnv("INTUI_API_KEY", "fake-intui-key-for-tests-only");
  vi.stubEnv("INTUI_PREVIEW_ACCESS_PASSWORD", PASSWORD);
  vi.stubEnv("INTUI_PREVIEW_SESSION_SECRET", "fake-long-intui-session-signing-secret-for-tests");
  state.createAdapter.mockReturnValue({ provider: { id: "intui" } });
  state.search.mockResolvedValue({ results: [{ status: "no_offers" }], offers: [] });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Intui preview landing and input gates", () => {
  it("returns disabled for empty or invalid input when preview is off", async () => {
    vi.stubEnv("INTUI_PREVIEW_ENABLED", "false");
    for (const data of [...malformed, VALID]) {
      expect(await loadIntuiPreview({ data })).toEqual({ kind: "disabled" });
    }
    expect(state.header).toHaveBeenCalledWith("Cache-Control", "no-store, private");
    expect(state.header).toHaveBeenCalledWith("X-Robots-Tag", "noindex, nofollow");
    expect(state.createAdapter).not.toHaveBeenCalled();
    expect(state.search).not.toHaveBeenCalled();
  });

  it("preserves the configuration and authentication gates even with missing input", async () => {
    vi.stubEnv("INTUI_PREVIEW_SESSION_SECRET", undefined);
    expect(await loadIntuiPreview({ data: EMPTY })).toEqual({ kind: "unconfigured" });
    vi.stubEnv("INTUI_PREVIEW_SESSION_SECRET", "fake-long-intui-session-signing-secret-for-tests");
    for (const data of [...malformed, VALID]) {
      expect(await loadIntuiPreview({ data })).toEqual({ kind: "authentication_required" });
    }
    expect(state.createAdapter).not.toHaveBeenCalled();
    expect(state.search).not.toHaveBeenCalled();
  });

  it("rejects invalid authenticated requests without using supplier quota, while valid input still works", async () => {
    expect(await unlockIntuiPreview({ data: { password: PASSWORD } })).toEqual({ kind: "authenticated" });
    for (const data of [...malformed, { ...VALID, from: "" }, { ...VALID, date: "2020-01-01" }, { ...VALID, to: VALID.from }]) {
      expect(await loadIntuiPreview({ data })).toMatchObject({ kind: "invalid" });
    }
    expect(state.createAdapter).not.toHaveBeenCalled();
    expect(state.search).not.toHaveBeenCalled();
    expect(await loadIntuiPreview({ data: VALID })).toEqual({ kind: "no_offers" });
    expect(state.search).toHaveBeenCalledTimes(1);
    expect(state.search).toHaveBeenCalledWith(
      expect.objectContaining({ pickupId: VALID.from, dropoffId: VALID.to, passengers: 2, luggage: 1 }),
      expect.objectContaining({ timeoutMs: 11000 }),
    );
  });
});
