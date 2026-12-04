import { describe, expect, it, vi } from "vitest";
import { supplierReadiness, supplierConfiguration, SUPPLIER_DIAGNOSTIC_PATH } from "@/search/supplier-readiness.server";
const host = "https://sleek-darkslateblue-narwhal-07.hostingersite.com";
const token = "a".repeat(64);
const env = {
  ARF_SUPPLIER_DIAGNOSTIC_TOKEN: token, ARF_CLIENT_ID_SECRET: "b".repeat(64),
  ARF_BUDGET_DIRECTORY: "/private/arf",
  INTUI_PREVIEW_ACCESS_PASSWORD: "c".repeat(64), INTUI_PREVIEW_SESSION_SECRET: "d".repeat(64),
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false", TRANSFERISE_PUBLIC_ENABLED: "false", ALPS2ALPS_PUBLIC_ENABLED: "false",
  INTUI_PREVIEW_ENABLED: "false", INTUI_LIVE_ENABLED: "false", GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "false",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "false", TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "false", ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "false",
  TRANSFERISE_SANDBOX_API_KEY: "tfx_test_secretfixture", TRANSFERISE_PRODUCTION_API_KEY: "tfx_secretfixture",
  GETTRANSFER_PRODUCTION_TOKEN: "secretfixture", INTUI_API_KEY: "secretfixture",
};
function request(base = host, auth = "Bearer " + token, method = "POST", suffix = "") {
  return new Request(base + SUPPLIER_DIAGNOSTIC_PATH + suffix, { method, headers: { authorization: auth } });
}
describe("temporary managed supplier readiness", () => {
  it("logs only bounded boolean diagnostics while keeping rejection identical", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const network = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
      const req = new Request("http://sleek-darkslateblue-narwhal-07.hostingersite.com" + SUPPLIER_DIAGNOSTIC_PATH, {
        method: "POST", headers: { authorization: "Bearer " + token, "x-forwarded-proto": "https" },
      });
      for (let i = 0; i < 2; i++) {
        const res = await supplierReadiness(req, env, true, network, reserve);
        expect(res.status).toBe(404);
        expect(await res.text()).toBe("Not found");
      }
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0]?.[0]).toBe("ARF supplier readiness rejected");
      expect(JSON.parse(String(warn.mock.calls[0]?.[1]))).toEqual({
        hostnameMatches: true, requestHttps: false, forwardedProtoHttps: true, localProxyPeer: false,
        tokenConfigured: true, tokenDistinct: true, authorizationPresent: true, authorizationMatches: true,
      });
      expect(JSON.stringify(warn.mock.calls)).not.toContain(token);
      expect(network).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
    } finally { warn.mockRestore(); }
  });
  it("denies off-host, insecure, GET, query, wrong token, and reused token without network or budget", async () => {
    const network = vi.fn<typeof fetch>(), reserve = vi.fn(() => true);
    for (const [req, config, managed] of [
      [request(), env, false], [request("https://example.com"), env, true],
      [request("http://sleek-darkslateblue-narwhal-07.hostingersite.com"), env, true],
      [request(host, "", "GET"), env, true], [request(host, "Bearer " + "e".repeat(64)), env, true],
      [request(host, "Bearer " + token, "POST", "?x=1"), env, true],
      [request(), {...env, ARF_CLIENT_ID_SECRET: token}, true],
      [request(), {...env, ARF_SUPPLIER_DIAGNOSTIC_TOKEN: ""}, true],
    ] as const) expect((await supplierReadiness(req, config, managed, network, reserve)).status).toBe(404);
    expect(network).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
  });
  it("accepts a single HTTPS forwarding header only from a native loopback peer on the verified staging host", async () => {
    const network = vi.fn<typeof fetch>(async url => String(url) === "https://api.ipify.org/" ?
      new Response("203.0.113.5") : new Response(null, { status: 200 }));
    const reserve = vi.fn(() => true);
    function proxyRequest(peer: string | undefined, proto: string | undefined, hostname = "sleek-darkslateblue-narwhal-07.hostingersite.com", auth = "Bearer " + token) {
      const headers = new Headers({ authorization: auth, "x-forwarded-for": "127.0.0.1", forwarded: "proto=https" });
      if (proto !== undefined) headers.set("x-forwarded-proto", proto);
      return Object.assign(new Request("http://" + hostname + SUPPLIER_DIAGNOSTIC_PATH, { method: "POST", headers }), {
        runtime: { node: { req: { socket: { remoteAddress: peer } } } }, ip: "127.0.0.1",
      });
    }
    for (const req of [
      proxyRequest(undefined, "https"), proxyRequest("8.8.8.8", "https"),
      proxyRequest("10.0.0.1", "https"), proxyRequest("127.0.0.2", "https"),
      proxyRequest("127.0.0.1", undefined), proxyRequest("127.0.0.1", "http"),
      proxyRequest("127.0.0.1", "https, http"), proxyRequest("127.0.0.1", "https, https"),
      proxyRequest("127.0.0.1", "https", "example.test"),
      proxyRequest("127.0.0.1", "https", undefined, ""),
    ]) {
      expect((await supplierReadiness(req, env, true, network, reserve)).status).toBe(404);
    }
    expect(network).not.toHaveBeenCalled(); expect(reserve).not.toHaveBeenCalled();
    expect((await supplierReadiness(proxyRequest("127.0.0.1", "https"), env, false, network, reserve)).status).toBe(404);
    for (const peer of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      expect((await supplierReadiness(proxyRequest(peer, "https"), env, true, network, reserve)).status).toBe(200);
    }
    expect(reserve).toHaveBeenCalledTimes(3);
    expect(network).toHaveBeenCalledTimes(21);
  });
  it("requires every explicit off flag and a durable budget", async () => {
    const network = vi.fn<typeof fetch>();
    expect((await supplierReadiness(request(), {...env, ALPS2ALPS_PUBLIC_ENABLED: "true"}, true, network, () => true)).status).toBe(409);
    expect((await supplierReadiness(request(), env, true, network, () => false)).status).toBe(429);
    expect(network).not.toHaveBeenCalled();
  });
  it("reports booleans only for secrets; makes fixed unauthenticated requests", async () => {
    const network = vi.fn<typeof fetch>(async (url, init) => {
      expect(init?.redirect).toBe("manual"); expect(init?.credentials).toBe("omit"); expect(init?.headers).toBeUndefined();
      if (String(url) === "https://api.ipify.org/") { expect(init?.method).toBe("GET"); return new Response("203.0.113.5"); }
      expect(init?.method).toBe("HEAD"); return new Response(null, {status:403});
    });
    const res = await supplierReadiness(request(), env, true, network, () => true);
    expect(res.status).toBe(200); expect(res.headers.get("cache-control")).toContain("no-store");
    const raw = await res.text(); expect(raw).not.toContain("secretfixture"); expect(raw).not.toContain(token);
    const report = JSON.parse(raw);
    expect(report.configuration.keys.transferiseProduction).toBe(true);
    expect(report.configuration.keys.gettransferSandbox).toBe(false);
    expect(report.outboundIPv4).toBe("203.0.113.5");
    expect(report.connectivity.gettransferProduction).toEqual({reachable:true,httpStatus:403});
    expect(network).toHaveBeenCalledTimes(7);
    expect(supplierConfiguration({...env, TRANSFERISE_PRODUCTION_API_KEY:"tfx_test_bad"}).keys.transferiseProduction).toBe(false);
  });
  it("handles network failure and oversized IP responses without exposing errors", async () => {
    const network = vi.fn<typeof fetch>(async url => {
      if (String(url) === "https://api.ipify.org/") return new Response("a".repeat(100));
      throw new Error("secretfixture");
    });
    const raw = await (await supplierReadiness(request(), env, true, network, () => true)).text();
    expect(raw).not.toContain("secretfixture");
    expect(JSON.parse(raw).outboundIPv4).toBeNull();
    expect(JSON.parse(raw).connectivity.intui.reachable).toBe(false);
  });
});
