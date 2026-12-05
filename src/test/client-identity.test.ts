import { webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clientBudgetKey, normalizeClientIp, resolveClientIp } from "@/search/client-identity.server";

const secret = "a".repeat(64);
const request = (headers: Record<string, string>, peer?: string, ip?: string) =>
  Object.assign(new Request("https://example.test/", { headers }), {
    runtime: { node: { req: { socket: { remoteAddress: peer } } } }, ip,
  });
beforeEach(() => { vi.stubGlobal("crypto", webcrypto); vi.stubEnv("ARF_CLIENT_ID_SECRET", undefined); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
describe("client identity", () => {
  it("canonicalizes IPv4, IPv6 and mapped IPv4 and rejects ambiguous literals", () => {
    expect(normalizeClientIp("8.8.8.8")).toBe("8.8.8.8");
    expect(normalizeClientIp("2001:0DB8:0:0:0:0:0:1")).toBe("2001:db8::1");
    expect(normalizeClientIp("::ffff:8.8.8.8")).toBe("8.8.8.8");
    for (const value of ["", "08.8.8.8", "256.0.0.1", "8.8.8.8:80", "8.8.8.8, 1.1.1.1", "fe80::1%eth0", "[::1]", "example.org", ":::", "2001::1::2"]) {
      expect(normalizeClientIp(value)).toBeNull();
    }
  });
  it("does not trust managed ingress before independent confirmation", async () => {
    const r = request({ "x-real-ip": "8.8.8.8" }, "127.0.0.1");
    expect(resolveClientIp(r, true)).toBeNull();
    expect(await clientBudgetKey(r, true, false, secret)).toBeNull();
  });
  it("defaults to the tested staging hostname only, still requires a native local peer", async () => {
    const headers = { "x-real-ip": "8.8.8.8" };
    const r = Object.assign(new Request("https://sleek-darkslateblue-narwhal-07.hostingersite.com/", { headers }), {
      runtime: { node: { req: { socket: { remoteAddress: "127.0.0.1" } } } },
    });
    expect(await clientBudgetKey(r, true, undefined, secret)).toMatch(/^[a-f0-9]{64}$/);
    expect(await clientBudgetKey(request(headers, "127.0.0.1"), true, undefined, secret)).toBeNull();
    expect(await clientBudgetKey(new Request(r.url, { headers }), true, undefined, secret)).toBeNull();
  });
  it("accepts only a verified local native peer and single valid real-IP header", () => {
    const h = { "x-real-ip": "8.8.8.8", "x-forwarded-for": "198.51.100.77", "cf-connecting-ip": "203.0.113.88", "forwarded": "for=198.51.100.77" };
    for (const peer of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      expect(resolveClientIp(request(h, peer), true, true)).toBe("8.8.8.8");
    }
    for (const peer of [undefined, "8.8.4.4", "10.0.0.1", "127.0.0.2"]) {
      expect(resolveClientIp(request(h, peer, "127.0.0.1"), true, true)).toBeNull();
    }
    for (const ip of ["", "8.8.8.8, 1.1.1.1", "127.0.0.1", "10.0.0.1", "100.64.0.1", "0.0.0.0", "224.0.0.1", "::1", "fc00::1", "fe80::1"]) {
      expect(resolveClientIp(request({ ...h, "x-real-ip": ip }, "::1"), true, true)).toBeNull();
    }
    expect(resolveClientIp(request({ "x-forwarded-for": "8.8.8.8" }, "::1"), true, true)).toBeNull();
  });
  it("keeps legacy header selection separate", () => {
    expect(resolveClientIp(request({ "cf-connecting-ip": "8.8.8.8", "x-real-ip": "1.1.1.1" }), false)).toBe("8.8.8.8");
    expect(resolveClientIp(request({ "x-real-ip": "1.1.1.1" }), false)).toBeNull();
  });
  it("requires a dedicated HMAC key on managed hosting and normalizes equivalent addresses", async () => {
    const r = (ip: string) => request({ "x-real-ip": ip }, "::1");
    expect(await clientBudgetKey(r("8.8.8.8"), true, true)).toBeNull();
    expect(await clientBudgetKey(r("8.8.8.8"), true, true, "weak")).toBeNull();
    const id = await clientBudgetKey(r("8.8.8.8"), true, true, secret);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(await clientBudgetKey(r("::ffff:8.8.8.8"), true, true, secret)).toBe(id);
    expect(await clientBudgetKey(r("8.8.4.4"), true, true, secret)).not.toBe(id);
    expect(await clientBudgetKey(r("8.8.8.8"), true, true, "b".repeat(64))).not.toBe(id);
    expect(await clientBudgetKey(r("2001:0db8:0:0::1"), true, true, secret))
      .toBe(await clientBudgetKey(r("2001:db8::1"), true, true, secret));
  });
});
