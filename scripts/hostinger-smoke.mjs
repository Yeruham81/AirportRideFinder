// Exercise the built Node runtime, not Vite's dev/preview server.
// No provider traffic, no real API credentials, and no external browser.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { access } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const entry = "hostinger-start.js";
await access(entry);
await access("hostinger-runtime.js");
await access("hostinger-dist/server/index.mjs");
await access("hostinger-dist/public/");

const socket = createServer();
socket.listen(0, "127.0.0.1");
await once(socket, "listening");
const port = socket.address().port;
await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
const base = "http://127.0.0.1:" + port;

const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(PUBLIC_TRANSFER_SEARCH_|TRANSFERISE_|GETTRANSFER_|INTUI_|ALPS2ALPS_)/.test(key)) {
    delete env[key];
  }
}
delete env.ARF_IP_DIAGNOSTIC_TOKEN;
Object.assign(env, {
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  NITRO_HOST: "127.0.0.1",
  PORT: String(port),
  NITRO_PORT: String(port),
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false",
});

async function request(path) {
  console.log("GET", path);
  try {
    const res = await fetch(base + path, { redirect: "manual", signal: AbortSignal.timeout(5000) });
    console.log("HTTP", res.status, path, "content-length", res.headers.get("content-length"));
    const body = await res.text();
    console.log("BODY", path, Buffer.byteLength(body), "bytes");
    return { res, body };
  } catch (error) {
    throw new Error("HTTP request failed: " + path, { cause: error });
  }
}

async function check(path, status = 200) {
  const { res, body } = await request(path);
  assert.equal(res.status, status, path + " HTTP status");
  if (path !== "/robots.txt" && path !== "/sitemap.xml") {
    assert.match(res.headers.get("x-robots-tag") ?? "", /noindex, nofollow/i, path);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/i, path);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(res.headers.get("x-frame-options"), "DENY", path);
    assert.equal(res.headers.get("referrer-policy"), "strict-origin-when-cross-origin", path);
  }
  return body;
}

async function withServer(extra, verify, mode = "direct") {
  const args = mode === "require"
    ? ["--input-type=commonjs", "-e", 'require("./hostinger-start.js")']
    : [entry];
  console.log("Starting managed server:", mode);
  const child = spawn(process.execPath, args, {
    env: { ...env, ...extra },
    stdio: "inherit",
  });
  let spawnError;
  child.on("error", (err) => { spawnError = err; });
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      if (spawnError) throw spawnError;
      assert.equal(child.exitCode, null, "server exited during startup");
      try {
        const res = await fetch(base + "/", { signal: AbortSignal.timeout(1000) });
        await res.arrayBuffer();
        ready = true;
        break;
      } catch {
        await sleep(250);
      }
    }
    assert.ok(ready, "Node server failed to become ready");
    await verify();
  } finally {
    if (child.exitCode === null && child.signalCode === null && !spawnError) {
      const exit = once(child, "exit");
      child.kill("SIGTERM");
      const stopped = await Promise.race([exit.then(() => true), sleep(3000).then(() => false)]);
      if (!stopped) {
        child.kill("SIGKILL");
        await exit;
      }
    }
  }
}

await withServer({}, async () => {
  const hidden = await fetch(base + "/__arf-ip-diagnostic", { method: "POST" });
  assert.equal(hidden.status, 404, "diagnostic disabled by default");
  await hidden.text();
  const home = await check("/");
  assert.match(home, /Compare Airport Transfer Prices Worldwide/);
  assert.match(home, /content="noindex, nofollow"/i);
  assert.match(home, /https:\/\/www\.airportridefinder\.com\//);
  const css = [...home.matchAll(/href="([^"]+\.css(?:\?[^"]*)?)"/g)]
    .map((m) => m[1]).find((url) => url.startsWith("/") && !url.startsWith("//"));
  assert.ok(css, "SSR must reference a local stylesheet");
  const { res: style, body: stylesheet } = await request(css);
  assert.equal(style.status, 200);
  assert.match(style.headers.get("content-type") ?? "", /text\/css/);
  assert.ok(stylesheet.length > 100);
  assert.match(style.headers.get("cache-control") ?? "", /immutable/i);
  const search = await check("/search");
  assert.match(search, /Find your airport transfer/);
  assert.match(search, /content="noindex, follow"/i);
  for (const path of [
    "/alps-preview", "/gettransfer-preview", "/gettransfer-production-preview",
    "/intui-preview", "/transferise-preview", "/transferise-production-preview",
  ]) {
    const html = await check(path);
    assert.match(html, /content="noindex, nofollow"/i, path);
  }
  assert.match(await check("/gettransfer-preview"), /GetTransfer private preview is disabled/);
  for (const path of [
    "/intui-preview", "/intui-preview?pax=0", "/intui-preview?pax=17",
    "/intui-preview?bags=-1", "/intui-preview?pax=2&bags=1",
  ]) {
    assert.match(await check(path), /This preview is disabled/, path);
  }
  assert.match(await check("/robots.txt"), /User-agent: \*\s+Disallow: \/\s*$/);
  assert.match(await check("/sitemap.xml"), /<loc>https:\/\/www\.airportridefinder\.com\/<\/loc>/);
  assert.match(await check("/hostinger-smoke-nonexistent", 404), /Page not found/);
});

// Even accidental activation flags must not enable providers on managed staging.
// The HTTP-only check does not execute browser JavaScript or contact Alps.
await withServer({
  // Prove the launcher overrides a misconfigured runtime marker.
  ARF_MANAGED_NODE: "false",
  ARF_IP_DIAGNOSTIC_TOKEN: "a".repeat(64),
  PUBLIC_TRANSFER_SEARCH_ENABLED: "true",
  TRANSFERISE_PUBLIC_ENABLED: "false",
  ALPS2ALPS_PUBLIC_ENABLED: "true",
  INTUI_PREVIEW_ENABLED: "true",
  INTUI_LIVE_ENABLED: "true",
  GETTRANSFER_SANDBOX_PREVIEW_ENABLED: "true",
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED: "true",
  TRANSFERISE_SANDBOX_PREVIEW_ENABLED: "true",
  TRANSFERISE_PRODUCTION_PREVIEW_ENABLED: "true",
  ALPS2ALPS_SANDBOX_PREVIEW_ENABLED: "true",
}, async () => {
  const home = await check("/");
  assert.match(home, /content="noindex, nofollow"/i);
  assert.match(home, /Live search is being prepared/);
  assert.match(await check("/gettransfer-preview"), /GetTransfer private preview is disabled/);
  assert.match(await check("/intui-preview"), /This preview is disabled/);
  for (const path of ["/alps-preview", "/gettransfer-production-preview", "/transferise-preview", "/transferise-production-preview"]) {
    assert.match(await check(path), /disabled/i, path);
  }
  const diagnosticPath = base + "/__arf-ip-diagnostic";
  const expected = "127.0.0.1";
  const headers = {
    "authorization": "Bearer " + "a".repeat(64),
    "x-arf-expected-ip": expected,
    "x-forwarded-for": "198.51.100.77, 203.0.113.88",
    "x-real-ip": "198.51.100.77",
    "cf-connecting-ip": "203.0.113.88",
  };
  for (const opts of [
    { method: "POST", headers: { ...headers, authorization: "Bearer " + "b".repeat(64) } },
    { method: "GET", headers },
  ]) {
    const denied = await fetch(diagnosticPath, opts);
    assert.equal(denied.status, 404);
    await denied.text();
  }
  const valid = await fetch(diagnosticPath, { method: "POST", headers });
  assert.equal(valid.status, 200, "authenticated diagnostic");
  assert.match(valid.headers.get("cache-control") ?? "", /no-store/);
  assert.match(valid.headers.get("x-robots-tag") ?? "", /noindex/);
  const raw = await valid.text();
  const report = JSON.parse(raw);
  assert.deepEqual(report.socket.expectedPositions, [1], "native socket must observe actual connection");
  assert.deepEqual(report.socket.spoofFirstPositions, []);
  assert.deepEqual(report.socket.spoofLastPositions, []);
  assert.deepEqual(report.headers["x-forwarded-for"].spoofFirstPositions, [1]);
  assert.deepEqual(report.headers["x-forwarded-for"].spoofLastPositions, [2]);
  for (const secret of [expected, "198.51.100.77", "203.0.113.88", "a".repeat(64)]) {
    assert.ok(!raw.includes(secret), "diagnostic must not disclose addresses or token");
  }
  console.log("Authenticated IP diagnostic and spoof checks passed.");
}, "require");

console.log("Hostinger Node SSR smoke checks passed (direct and require startup).");
