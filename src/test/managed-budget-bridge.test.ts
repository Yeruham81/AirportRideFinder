import { afterEach, describe, expect, it, vi } from "vitest";
import { consumePublicSearchBudget, resetPublicSearchBudgetForTests } from "@/search/public-search-security.server";
import { consumePreviewLimit, resetPreviewLimitForTests } from "@/search/intui-preview-security";
const symbol = Symbol.for("arf.managed-budget.v1");
const root = globalThis as unknown as Record<symbol, unknown>;
const id = "a".repeat(64);
afterEach(() => {
  delete root[symbol];
  vi.unstubAllEnvs();
  resetPublicSearchBudgetForTests();
  resetPreviewLimitForTests();
});
describe("managed budget dispatch", () => {
  it("denies without a bridge instead of falling back to memory", () => {
    vi.stubEnv("ARF_MANAGED_NODE", "true");
    expect(consumePublicSearchBudget(id, "quote", 1000)).toBe(false);
    expect(consumePreviewLimit("login", undefined, 1000)).toBe(false);
  });
  it("uses shared bridge for every public and preview budget", () => {
    vi.stubEnv("ARF_MANAGED_NODE", "true");
    const publicBudget = vi.fn(() => true);
    const previewBudget = vi.fn(() => false);
    root[symbol] = { publicBudget, previewBudget };
    expect(consumePublicSearchBudget(id, "places", 1000)).toBe(true);
    expect(publicBudget).toHaveBeenCalledWith(id, "places", 1000);
    for (const action of ["login", "search", "autocomplete"] as const) {
      expect(consumePreviewLimit(action, "session", 1000)).toBe(false);
      expect(previewBudget).toHaveBeenCalledWith(action, "session", 1000);
    }
  });
  it("denies exceptions and ignores the bridge on legacy hosting", () => {
    vi.stubEnv("ARF_MANAGED_NODE", "true");
    const fail = vi.fn(() => { throw new Error("storage unavailable"); });
    root[symbol] = { publicBudget: fail, previewBudget: fail };
    expect(consumePublicSearchBudget(id, "quote", 1000)).toBe(false);
    expect(consumePreviewLimit("login", undefined, 1000)).toBe(false);
    vi.stubEnv("ARF_MANAGED_NODE", "false");
    expect(consumePublicSearchBudget(id, "quote", 1000)).toBe(true);
    expect(consumePreviewLimit("login", undefined, 1000)).toBe(true);
    expect(fail).toHaveBeenCalledTimes(2);
  });
});
