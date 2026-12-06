// Exercise the built Node runtime, not Vite's dev/preview server.
// No provider traffic, no real API credentials, and no external browser.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import { access, readFile } from "node:fs/promises";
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
delete env.ARF_CLIENT_ID_SECRET;
delete env.ARF_BUDGET_DIRECTORY;
delete env.ARF_BUDGET_PROBE_TOKEN;
delete env.ARF_SUPPLIER_DIAGNOSTIC_TOKEN;
delete env.ARF_QUOTE_CHECK_TOKEN;
Object.assign(env, {
  NODE_ENV: "production",
  HOST: "127.0.0.1",
  NITRO_HOST: "127.0.0.1",
  PORT: String(port),
  NITRO_PORT: String(port),
  PUBLIC_TRANSFER_SEARCH_ENABLED: "false",
  ARF_INDEXING_ENABLED: "false",
  ARF_MANAGED_ALPS_PUBLIC_ENABLED: "false",
  ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED: "false",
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
    assert.equal(res.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=(), payment=(), usb=()", path);
    assert.equal(res.headers.get("content-security-policy"), "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; connect-src 'self' https://booking.alps2alps.com", path);
    assert.match(res.headers.get("content-security-policy-report-only") ?? "", /script-src 'self'(?:;|$)/, path);
    assert.match(res.headers.get("content-security-policy-report-only") ?? "", /https:\/\/fonts\.gstatic\.com/, path);
    assert.equal(res.headers.get("strict-transport-security"), null, "local HTTP must not assert HSTS");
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
  assert.equal(hidden.status, 404, "retired diagnostic route");
  await hidden.text();
  const disabled = await fetch(base + "/__arf-budget-probe", { method: "POST", headers: { authorization: "Bearer " + "b".repeat(64) } });
  assert.equal(disabled.status, 404, "budget probe off without explicit token");
  await disabled.text();
  assert.equal(await check("/__arf-supplier-readiness", 404), "Not found");
  const diagnostic = await fetch(base + "/__arf-supplier-readiness", { method: "POST" });
  assert.equal(diagnostic.status, 404);
  assert.equal(await diagnostic.text(), "Not found");
  for (const path of ["/__arf-quote-check/transferise-sandbox", "/__arf-quote-check/transferise-production", "/__arf-quote-check/alps-public", "/__arf-quote-check/alps-sandbox", "/__arf-quote-check/gettransfer-sandbox", "/__arf-quote-check/gettransfer-production", "/__arf-quote-check/intui"]) {
    assert.equal(await check(path, 404), "Not found");
    const denied = await fetch(base + path, {method:"POST", headers:{authorization:"Bearer "+"a".repeat(64),"x-forwarded-proto":"https"}});
    assert.equal(denied.status,404);
    assert.equal(await denied.text(),"Not found");
  }
  // Use native HTTP for the explicit Host header; Fetch may normalize it
  // back to the loopback URL's authority. Never follow the external redirect.
  function requestWithHost(host, method, path) {
    return new Promise((resolve, reject) => {
      const req=httpRequest({hostname:"127.0.0.1",port,method,path,headers:{Host:host}}, res=>{
        res.on("error",reject);
        res.on("end",()=>resolve({status:res.statusCode,headers:res.headers}));
        res.resume();
      });
      req.setTimeout(5000,()=>req.destroy(new Error("local Host probe timeout")));
      req.on("error",reject);req.end();
    });
  }
  for (const method of ["GET", "HEAD"]) {
    const redirect = await requestWithHost("airportridefinder.com",method,"/search?test=1");
    console.log("CANONICAL PROBE",method,redirect.status,redirect.headers.location??null);
    assert.equal(redirect.status,308,"managed apex canonical redirect");
    assert.equal(redirect.headers.location,"https://www.airportridefinder.com/search?test=1");
    assert.match(redirect.headers["cache-control"]??"",/no-store/);
    assert.match(redirect.headers["x-robots-tag"]??"",/noindex/);
    assert.equal(redirect.headers["strict-transport-security"],"max-age=300");
  }
  const canonical = await requestWithHost("www.airportridefinder.com","GET","/search");
  assert.equal(canonical.status,200,"canonical host must not redirect");
  assert.equal(canonical.headers["strict-transport-security"],"max-age=300");
  assert.match(canonical.headers["content-security-policy"], /https:\/\/\*\.google-analytics\.com/);
  assert.match(canonical.headers["content-security-policy-report-only"], /script-src 'self' https:\/\/www\.googletagmanager\.com/);
  const privatePage = await requestWithHost("www.airportridefinder.com","GET","/intui-preview");
  assert.doesNotMatch(privatePage.headers["content-security-policy"], /google-analytics|googletagmanager/);
  const retiredApex = await requestWithHost("airportridefinder.com","GET","/__arf-ip-diagnostic");
  assert.equal(retiredApex.status,404,"retired diagnostic takes precedence");
  assert.equal(retiredApex.headers["strict-transport-security"],"max-age=300");
  for (const host of ["localhost","sleek-darkslateblue-narwhal-07.hostingersite.com","airportridefinder.com.invalid"]) {
    const other = await requestWithHost(host,"GET","/");
    assert.equal(other.headers["strict-transport-security"],undefined,"HSTS must not affect unrelated or temporary hosts");
  }
  const home = await check("/");
  assert.match(home, /href="mailto:contact@airportridefinder\.com"/);
  assert.doesNotMatch(home, /admin@airportridefinder\.com/);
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
  const expectedRobots = process.env.ARF_INDEXING_ENABLED === "true"
    ? await readFile("public/robots.txt", "utf8")
    : "User-agent: *\nDisallow: /\n";
  assert.equal(await check("/robots.txt"), expectedRobots);
  assert.match(await check("/sitemap.xml"), /<loc>https:\/\/www\.airportridefinder\.com\/<\/loc>/);
  assert.match(await check("/hostinger-smoke-nonexistent", 404), /Page not found/);
});

// Even accidental activation flags must not enable providers on managed staging.
// The HTTP-only check does not execute browser JavaScript or contact Alps.
await withServer({
  // Prove the launcher overrides a misconfigured runtime marker.
  ARF_MANAGED_NODE: "false",
  ARF_IP_DIAGNOSTIC_TOKEN: "a".repeat(64),
  ARF_BUDGET_PROBE_TOKEN: "b".repeat(64),
  ARF_SUPPLIER_DIAGNOSTIC_TOKEN: "c".repeat(64),
  ARF_QUOTE_CHECK_TOKEN: "d".repeat(64),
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
  for (const method of ["GET", "POST"]) {
    const retiredSupplier = await fetch(base + "/__arf-supplier-readiness", {
      method, headers: { authorization: "Bearer " + "c".repeat(64), "x-forwarded-proto": "https" },
    });
    assert.equal(retiredSupplier.status, 404, "supplier readiness retired even with stale token");
    assert.match(retiredSupplier.headers.get("cache-control") ?? "", /no-store/);
    assert.match(retiredSupplier.headers.get("x-robots-tag") ?? "", /noindex/);
    assert.equal(await retiredSupplier.text(), "Not found");
  }
  for (const path of ["/__arf-quote-check/transferise-sandbox", "/__arf-quote-check/transferise-production", "/__arf-quote-check/alps-public", "/__arf-quote-check/alps-sandbox", "/__arf-quote-check/gettransfer-sandbox", "/__arf-quote-check/gettransfer-production", "/__arf-quote-check/intui"]) {
    for (const method of ["GET","POST"]) {
      const res = await fetch(base+path,{method,headers:{authorization:"Bearer "+"d".repeat(64),"x-forwarded-proto":"https"}});
      assert.equal(res.status,404);assert.equal(await res.text(),"Not found");
      assert.match(res.headers.get("cache-control")??"",/no-store/);
    }
  }
  const retired = await fetch(base + "/__arf-ip-diagnostic", {
    method: "POST",
    headers: { authorization: "Bearer " + "a".repeat(64), "x-arf-expected-ip": "127.0.0.1" },
  });
  assert.equal(retired.status, 404, "diagnostic remains retired even with stale token");
  assert.match(retired.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(await retired.text(), "Not found");
  for (const method of ["GET", "POST"]) {
    const probe = await fetch(base + "/__arf-budget-probe", { method, headers: { authorization: "Bearer " + "b".repeat(64) } });
    assert.equal(probe.status, 404, "budget probe retired even with stale token");
    assert.match(probe.headers.get("cache-control") ?? "", /no-store/);
    assert.match(probe.headers.get("x-robots-tag") ?? "", /noindex/);
    assert.equal(await probe.text(), "Not found");
  }
}, "require");

console.log("Hostinger Node SSR smoke checks passed (direct and require startup).");


// Explicit indexing opt-in; SSR availability only, no browser or supplier calls.
await withServer({
  ARF_INDEXING_ENABLED: "true",
  PUBLIC_TRANSFER_SEARCH_ENABLED: "true",
  ARF_MANAGED_ALPS_PUBLIC_ENABLED: "true",
  ALPS2ALPS_PUBLIC_ENABLED: "true",
}, async () => {
  function probe(host, method, path) {
    return new Promise((resolve, reject) => {
      const req = httpRequest({hostname:"127.0.0.1",port,method,path,headers:{Host:host}}, res=>{
        const chunks=[];
        res.on("error",reject);
        res.on("data",chunk=>chunks.push(chunk));
        res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks).toString("utf8")}));
      });
      req.setTimeout(5000,()=>req.destroy(new Error("SEO Host probe timeout")));
      req.on("error",reject);req.end();
    });
  }
  const home = await probe("www.airportridefinder.com","GET","/");
  assert.equal(home.status,200);
  assert.equal(home.headers["x-robots-tag"],undefined,"canonical landing permits indexing");
  assert.match(home.headers["cache-control"],/no-store/);
  assert.equal(home.headers["strict-transport-security"],"max-age=300");
  assert.match(home.body,/content="index, follow"/i);
  assert.match(home.body,/https:\/\/www\.airportridefinder\.com\//i);
  // Inspect the actual server-rendered HTML and existing public assets.
  const head = home.body.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? "";
  function tagValue(tagName, key, value, attribute) {
    const tags = [...head.matchAll(new RegExp("<"+tagName+"\\b[^>]*>", "gi"))].map(m=>m[0]);
    const matching = tags.filter(tag=>tag.includes(key+'="'+value+'"'));
    assert.equal(matching.length,1,key+"="+value+" must occur once");
    const attr=matching[0].match(new RegExp(attribute+'="([^"]+)"'));
    assert.ok(attr,"missing "+attribute+" for "+value);
    return attr[1];
  }
  const origin="https://www.airportridefinder.com";
  const title="Compare Airport Transfer Prices Worldwide | AirportRideFinder";
  assert.equal(head.match(/<title>([^<]*)<\/title>/i)?.[1],title);
  assert.equal(tagValue("link","rel","canonical","href"),origin+"/");
  assert.equal(tagValue("meta","property","og:url","content"),origin+"/");
  assert.equal(tagValue("meta","property","og:title","content"),title);
  assert.equal(tagValue("meta","name","twitter:title","content"),title);
  const description=tagValue("meta","name","description","content");
  assert.equal(tagValue("meta","property","og:description","content"),description);
  assert.equal(tagValue("meta","name","twitter:description","content"),description);
  assert.equal(tagValue("meta","name","twitter:card","content"),"summary_large_image");
  const image=new URL(tagValue("meta","property","og:image","content"));
  assert.equal(image.origin,origin);
  assert.match(image.pathname,/^\/assets\/hero-airport-.*\.jpg$/);
  assert.equal(tagValue("meta","name","twitter:image","content"),image.href);
  assert.equal(tagValue("meta","property","og:image:type","content"),"image/jpeg");
  assert.equal(tagValue("meta","name","twitter:image:alt","content"),tagValue("meta","property","og:image:alt","content"));
  const heroTag=[...home.body.matchAll(/<img\b[^>]*>/gi)].map(m=>m[0]).find(tag=>/hero-airport-desktop-[^"]+\.webp/.test(tag));
  assert.ok(heroTag && /fetchpriority="high"/i.test(heroTag),"SSR hero must be high priority");
  const mobileTag=[...home.body.matchAll(/<source\b[^>]*>/gi)].map(m=>m[0]).find(tag=>/hero-airport-mobile-[^"]+\.webp/.test(tag));
  assert.ok(mobileTag && /media="\(max-width: 639px\)"/i.test(mobileTag),"SSR mobile source");
  for(const [tag,attribute,bytes] of [[heroTag,"src",80352],[mobileTag,"srcset",75386]]) {
    const path=tag.match(new RegExp('\\b'+attribute+'="([^"]+)"','i'))?.[1];
    assert.ok(path?.startsWith("/assets/"));
    const res=await fetch(base+path);
    assert.equal(res.status,200);
    assert.match(res.headers.get("content-type")??"",/image\/webp/);
    // Managed CDN may transform an asset on production, but local build must preserve bytes.
    assert.equal((await res.arrayBuffer()).byteLength,bytes);
  }
  const imageResponse=await fetch(base+image.pathname);
  assert.equal(imageResponse.status,200);
  assert.match(imageResponse.headers.get("content-type")??"",/image\/jpeg/);
  assert.ok((await imageResponse.arrayBuffer()).byteLength>1000);
  const iconPath=tagValue("link","rel","icon","href");
  assert.equal(iconPath,"/favicon.ico");
  const iconResponse=await fetch(base+iconPath);
  assert.equal(iconResponse.status,200);
  const ico=Buffer.from(await iconResponse.arrayBuffer());
  assert.equal(ico.readUInt16LE(2),1,"ICO format");
  const entries=Array.from({length:ico.readUInt16LE(4)},(_,i)=>[ico[6+i*16]||256,ico[7+i*16]||256]);
  console.log("FAVICON_DIMENSIONS",JSON.stringify(entries));
  assert.ok(entries.some(([w,h])=>w===h && w>=48),"favicon must include a square image of at least 48px");
  const jsonLd=[...home.body.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.equal(jsonLd.length,1,"one SSR JSON-LD graph");
  const graph=JSON.parse(jsonLd[0][1]);
  assert.equal(graph["@context"],"https://schema.org");
  assert.deepEqual(graph["@graph"].map(node=>node["@type"]),["Organization","WebSite","WebPage","Service"]);
  for(const node of graph["@graph"]) {
    assert.equal(node.url,origin+"/");
    assert.ok(node["@id"].startsWith(origin+"/#"));
  }
  assert.equal(graph["@graph"][1].name,"AirportRideFinder");
  assert.equal(graph["@graph"][3].serviceType,"Airport transfer comparison");
  assert.doesNotMatch(JSON.stringify(graph),/TaxiService|AggregateRating|SearchAction|bookingUrl/);
  // robots.txt is a static Nitro asset selected at BUILD time, independently
  // of the runtime indexing flags above. CI executes this script with both
  // locked and explicitly released builds, passing the matching build flag.
  const robots=await probe("www.airportridefinder.com","GET","/robots.txt");
  assert.equal(robots.status,200);
  const sourceRules=await readFile("public/robots.txt","utf8");
  if(process.env.ARF_INDEXING_ENABLED==="true"){
    assert.equal(robots.body,sourceRules,"released build must serve the public rules");
    assert.match(robots.body,/Disallow: \/search/);
    assert.match(robots.body,/Disallow: \/_serverFn/);
    assert.match(robots.body,/Sitemap: https:\/\/www\.airportridefinder\.com\/sitemap\.xml/);
    console.log("PASS public robots.txt from explicitly released build");
  }else{
    assert.equal(robots.body,"User-agent: *\nDisallow: /\n","locked build remains blocked despite runtime flag");
    console.log("PASS locked robots.txt preserved despite runtime release flag");
  }
  const sitemap=await probe("www.airportridefinder.com","GET","/sitemap.xml");
  assert.equal(sitemap.status,200);
  assert.deepEqual([...sitemap.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]),[origin+"/"]);
  console.log("PASS SSR metadata, social image, favicon, JSON-LD, robots and sitemap");
  for(const [host,path,status] of [
    ["www.airportridefinder.com","/search",200],
    ["www.airportridefinder.com","/search?fromq=example",200],
    ["www.airportridefinder.com","/intui-preview",200],
    ["www.airportridefinder.com","/nonexistent-release-check",404],
    ["www.airportridefinder.com","/__arf-budget-probe",404],
    ["sleek-darkslateblue-narwhal-07.hostingersite.com","/",200],
  ]){
    const r=await probe(host,"GET",path);
    assert.equal(r.status,status,host+path);
    assert.match(r.headers["x-robots-tag"]??"",/noindex, nofollow/i,host+path);
    assert.match(r.headers["cache-control"]??"",/no-store/);
    if(path.startsWith("/search") || path.endsWith("-preview")){
      assert.doesNotMatch(r.body,/<script\b[^>]*type="application\/ld\+json"/i);
      assert.doesNotMatch(r.body,/<meta\b[^>]*property="og:image"/i);
    }
  }
  for(const method of ["GET","HEAD"]){
    const redirect=await probe("airportridefinder.com",method,"/");
    assert.equal(redirect.status,308);
    assert.equal(redirect.headers.location,origin+"/");
    assert.equal(redirect.headers["x-robots-tag"],undefined,"released apex home redirect must not send noindex");
    assert.match(redirect.headers["cache-control"]??"",/no-store/);
    assert.equal(redirect.headers["strict-transport-security"],"max-age=300");
  }
  console.log("PASS explicit SEO release limited to canonical successful landing; clean apex homepage redirect");
});
