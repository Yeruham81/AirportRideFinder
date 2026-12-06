// Stage 5a: exercise the exact built managed Node app in real Chromium.
// No new package dependency; use Node 24 WebSocket and Chrome DevTools Protocol.
// Browser egress is blocked; font CSS is replaced by an empty stylesheet.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createServer as createHttpsServer } from "node:https";
import { createHash, X509Certificate } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fakeManagedSecrets } from "./managed-test-canaries.mjs";

async function until(fn, label, ms=15000) {
  const end=Date.now()+ms;
  let last;
  while(Date.now()<end) {
    try { const value=await fn(); if(value) return value; }
    catch(e) { last=e; }
    await sleep(100);
  }
  throw Error("Timed out: "+label+(last?" ("+last.message+")":""));
}
const probe=createServer();
probe.listen(0,"127.0.0.1");
await once(probe,"listening");
const port=probe.address().port;
await new Promise((res,rej)=>probe.close(e=>e?rej(e):res()));
const base="http://127.0.0.1:"+port;
const profile=await mkdtemp(join(tmpdir(),"arf-chromium-"));
const children=[];
function launch(bin,args,env) {
  const child=spawn(bin,args,{env,stdio:["ignore","ignore","inherit"]});
  child.on("error",e=>console.error("Child launch failed:",e.message));
  children.push(child);
  return child;
}
async function stop(child) {
  if(child.exitCode!==null||child.signalCode!==null||!child.pid)return;
  const exited=once(child,"exit");
  child.kill("SIGTERM");
  if(!await Promise.race([exited.then(()=>true),sleep(2000).then(()=>false)])){
    child.kill("SIGKILL");await exited;
  }
}
const env={...process.env};
for(const key of Object.keys(env)) if(/^(PUBLIC_TRANSFER_SEARCH_|TRANSFERISE_|ALPS2ALPS_|GETTRANSFER_|INTUI_|ARF_)/.test(key))delete env[key];
// Deliberately hostile flags: managed isolation must override them. No secrets.
for(const key of ["PUBLIC_TRANSFER_SEARCH_ENABLED","TRANSFERISE_PUBLIC_ENABLED","ALPS2ALPS_PUBLIC_ENABLED",
  "INTUI_PREVIEW_ENABLED","INTUI_LIVE_ENABLED","GETTRANSFER_SANDBOX_PREVIEW_ENABLED","GETTRANSFER_PRODUCTION_PREVIEW_ENABLED",
  "TRANSFERISE_SANDBOX_PREVIEW_ENABLED","TRANSFERISE_PRODUCTION_PREVIEW_ENABLED","ALPS2ALPS_SANDBOX_PREVIEW_ENABLED"])env[key]="true";
Object.assign(env,fakeManagedSecrets,{NODE_ENV:"production",ARF_MANAGED_NODE:"false",HOST:"127.0.0.1",NITRO_HOST:"127.0.0.1",PORT:String(port),NITRO_PORT:String(port)});
let ws, tlsProxy;
const publicOrigin="https://www.airportridefinder.com";
const tagUrl="https://www.googletagmanager.com/gtag/js?id=G-Y7CJTR9LW1";
const canonicalResponses=[], boundaryErrors=[];
let canonicalTest=false, tagLoads=0;
try {
  launch(process.execPath,["hostinger-start.js"],env);
  await until(async()=>{const r=await fetch(base,{signal:AbortSignal.timeout(1000)});await r.text();return r.ok;},"managed server");
  // Real local TLS, rather than reconstructing requests from CDP's partial
  // intercepted headers. Chromium generates Fetch Metadata itself. Pin the
  // one ephemeral certificate; no blanket certificate-error bypass.
  const keyPath=join(profile,"arf-local.key"), certPath=join(profile,"arf-local.pem");
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","1",
    "-subj","/CN=www.airportridefinder.com","-addext","subjectAltName=DNS:www.airportridefinder.com",
    "-keyout",keyPath,"-out",certPath],{stdio:"ignore"});
  const key=await readFile(keyPath), cert=await readFile(certPath);
  const pin=createHash("sha256").update(new X509Certificate(cert).publicKey.export({type:"spki",format:"der"})).digest("base64");
  tlsProxy=createHttpsServer({key,cert},(req,res)=>{
    if(req.headers.host!=="www.airportridefinder.com" || !req.url?.startsWith("/") || req.url.startsWith("//")){
      res.writeHead(421);res.end("Wrong test host");return;
    }
    const url=new URL(req.url,publicOrigin);
    const headers={...req.headers,"x-forwarded-proto":"https"};
    delete headers.connection;
    // Forward original browser Origin, Referer and Sec-Fetch-Site unchanged.
    const upstream=httpRequest({hostname:"127.0.0.1",port,path:req.url,method:req.method,headers},reply=>{
      canonicalResponses.push({method:req.method,path:url.pathname,status:reply.statusCode,
        type:String(reply.headers["content-type"]??"").split(";")[0],
        rpc:url.pathname.startsWith("/_serverFn"),
        fetchSite:req.headers["sec-fetch-site"]??null,
        originMatches:req.headers.origin===publicOrigin});
      res.writeHead(reply.statusCode,reply.headers);
      reply.on("error",()=>res.destroy());
      reply.pipe(res);
    });
    upstream.on("error",()=>{if(!res.headersSent)res.writeHead(502);res.end();});
    upstream.setTimeout(10000,()=>upstream.destroy());
    req.on("error",()=>upstream.destroy());
    res.on("close",()=>{if(!res.writableEnded)upstream.destroy();});
    req.pipe(upstream);
  });
  tlsProxy.listen(0,"127.0.0.1");
  await once(tlsProxy,"listening");
  const tlsPort=tlsProxy.address().port;
  launch(process.env.CHROME_BIN||"google-chrome",["--headless=new","--no-sandbox","--disable-dev-shm-usage",
    "--disable-background-networking","--no-first-run","--no-default-browser-check",
    "--host-resolver-rules=MAP www.airportridefinder.com 127.0.0.1:"+tlsPort+", MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--ignore-certificate-errors-spki-list="+pin,"--no-proxy-server",
    "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],process.env);
  const debugPort=await until(async()=>{
    const value=Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]);
    return Number.isInteger(value)&&value>0?value:null;
  },"Chromium debugging port",60000);
  const page=await until(async()=>{
    const pages=await (await fetch("http://127.0.0.1:"+debugPort+"/json/list",{signal:AbortSignal.timeout(2000)})).json();
    return pages.find(x=>x.type==="page"&&x.webSocketDebuggerUrl);
  },"Chromium page target",15000);
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await once(ws,"open");
  let next=0;
  const pending=new Map(),exceptions=[],external=[],badResponses=[],interceptErrors=[];
  const interceptPending=new Set(), cancelledNetworkRequests=new Set(), networkInFlight=new Set();
  const documentResponses=new Map();
  let lastNetworkActivity=Date.now();
  function networkActivity(){lastNetworkActivity=Date.now();}
  async function drainNetwork(){
    await until(()=>interceptPending.size===0&&networkInFlight.size===0&&Date.now()-lastNetworkActivity>=300,
      "network and interception quiet window",15000);
  }
  function cdp(method,params={}) {
    return new Promise((resolve,reject)=>{
      const id=++next;
      const timeout=setTimeout(()=>{pending.delete(id);reject(Error("CDP timeout: "+method));},10000);
      pending.set(id,{resolve,reject,timeout});
      ws.send(JSON.stringify({id,method,params}));
    });
  }
  ws.addEventListener("message",event=>{
    const m=JSON.parse(event.data);
    if(m.id){
      const p=pending.get(m.id);
      if(!p)return;
      clearTimeout(p.timeout);pending.delete(m.id);
      if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result);
      return;
    }
    if(m.method==="Runtime.exceptionThrown")exceptions.push(m.params.exceptionDetails?.exception?.description??m.params.exceptionDetails?.text??"exception");
    if(canonicalTest && m.method==="Runtime.consoleAPICalled" && m.params.type==="error"){
      // Only isolated synthetic data are in this browser. Record a bounded,
      // query-stripped diagnostic of errors caught by React's error boundary.
      const redact=value=>String(value??"").replace(/https?:\/\/[^\s"'<>]+/g,raw=>{
        try{const u=new URL(raw);return u.origin+u.pathname;}catch{return "[url]";}
      }).replace(/ARF_PRIVATE_[A-Z_]+/g,"[synthetic location]").slice(0,600);
      boundaryErrors.push(m.params.args.map(arg=>redact(arg.description??arg.value??arg.type)));
    }
    if(m.method==="Network.requestWillBeSent"){
      networkInFlight.add(m.params.requestId);networkActivity();
    }
    if(m.method==="Network.loadingFinished"||m.method==="Network.loadingFailed"){
      networkInFlight.delete(m.params.requestId);networkActivity();
      if(m.method==="Network.loadingFailed"&&m.params.canceled===true)
        cancelledNetworkRequests.add(m.params.requestId);
    }
    if(m.method==="Network.responseReceived"){
      const r=m.params.response;
      if(m.params.type==="Document")documentResponses.set(m.params.loaderId,{status:r.status,url:r.url});
      if(r.url.startsWith(base+"/")&&r.status>=400&&m.params.type!=="Document")badResponses.push([new URL(r.url).pathname,r.status]);
    }
    if(m.method==="Fetch.requestPaused"){
      const {requestId,request,networkId}=m.params;
      const origin=new URL(request.url).origin;
      const allowedLocal=origin===base || (canonicalTest && origin===publicOrigin), stubFont=origin==="https://fonts.googleapis.com";
      networkActivity();
      let action;
      if(canonicalTest && request.url===tagUrl){
        tagLoads++;
        // Record the actual script request but use an inert tag. Inspect
        // dataLayer separately; this is not Google's network payload.
        action=cdp("Fetch.fulfillRequest",{requestId,responseCode:200,responseHeaders:[{name:"Content-Type",value:"application/javascript"}],body:Buffer.from("window.__arfMockTagLoaded=true;").toString("base64")});
      }else if(allowedLocal)action=cdp("Fetch.continueRequest",{requestId});
      else if(stubFont){
        action=cdp("Fetch.fulfillRequest",{requestId,responseCode:200,responseHeaders:[{name:"Content-Type",value:"text/css"}],body:""});
      }else{
        external.push(new URL(request.url).origin);
        action=cdp("Fetch.failRequest",{requestId,errorReason:"BlockedByClient"});
      }
      // Retain every failure with its request identity. Classify a stale ID
      // only after Network.loadingFailed independently confirms cancellation.
      // Never excuse an error on an unexpected external request.
      interceptPending.add(action);
      action.catch(e=>interceptErrors.push({
        message:e.message,networkId:networkId??null,origin,
        path:new URL(request.url).pathname,allowedLocal,stubFont,
      })).finally(()=>{interceptPending.delete(action);networkActivity();});
    }
  });
  await cdp("Page.enable");await cdp("Runtime.enable");await cdp("Network.enable");
  // Capture policy events from document start. Report-only violations are
  // observations, not regressions; enforced violations must be absent.
  await cdp("Page.addScriptToEvaluateOnNewDocument",{source:`
    window.__arfCspEvents=[];
    document.addEventListener("securitypolicyviolation",event=>{
      window.__arfCspEvents.push({disposition:event.disposition,directive:event.effectiveDirective});
    });
  `});
  const observedCsp=new Map();
  await cdp("Network.setCacheDisabled",{cacheDisabled:true});
  await cdp("Fetch.enable",{patterns:[{urlPattern:"*"}]});
  async function evaluate(expression) {
    const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
    return r.result.value;
  }
  async function navigate(path,status=200,timeoutMs=15000) {
    await drainNetwork();
    const target=base+path;
    const r=await cdp("Page.navigate",{url:target});
    assert.equal(r.errorText,undefined);
    assert.ok(r.loaderId,"expected full document navigation");
    await until(async()=>documentResponses.has(r.loaderId)&&await evaluate("document.readyState === 'complete' && location.href === "+JSON.stringify(target)),"load "+path,timeoutMs);
    const response=documentResponses.get(r.loaderId);
    assert.equal(response.url,target,path+" document URL");
    assert.equal(response.status,status,path+" HTTP status");
    const events=await evaluate("window.__arfCspEvents || []");
    for(const event of events){
      assert.notEqual(event.disposition,"enforce",path+" enforced CSP violation: "+event.directive);
      observedCsp.set(event.directive,(observedCsp.get(event.directive)??0)+1);
    }
    const html=await evaluate("document.documentElement.outerHTML");
    for(const [key,value] of Object.entries(fakeManagedSecrets))
      assert.ok(!html.includes(value),"fake runtime credential in rendered document: "+key+" "+path);
  }
  async function checkDisabled(width,path) {
    await navigate(path);
    const state=await evaluate("({ text:document.body.innerText, overflow:document.documentElement.scrollWidth-innerWidth, form:!!document.querySelector('form[aria-label=\"Search airport transfers\"]'), disabled:[...document.querySelectorAll('form[aria-label=\"Search airport transfers\"] input,form[aria-label=\"Search airport transfers\"] select,form[aria-label=\"Search airport transfers\"] button')].every(el=>el.matches(':disabled')), inputs:document.querySelectorAll('form[aria-label=\"Search airport transfers\"] input').length, robots:document.querySelector('meta[name=robots]')?.content, scripts:performance.getEntriesByType('resource').filter(r=>r.name.startsWith(location.origin)&&/\\.js(?:\\?|$)/.test(r.name)).length, hero:[...document.images].every(i=>i.complete&&i.naturalWidth>0) })");
    assert.ok(state.form&&state.inputs>=2&&state.disabled,"search form must remain disabled");
    assert.match(state.text,/Live search is being prepared/);
    assert.doesNotMatch(state.text,/fictional provider|sample results|This page didn't load/i);
    assert.match(state.robots,/noindex/i);
    assert.ok(state.overflow<=1,"horizontal overflow at "+width+"px: "+state.overflow);
    assert.ok(state.scripts>0,"built JavaScript must load");
    assert.ok(state.hero,"images must load");
    console.log("PASS",width+"px",path,"disabled form / layout / scripts / noindex");
  }
  for(const width of [360,390,768,1440]) {
    await cdp("Emulation.setDeviceMetricsOverride",{width,height:900,deviceScaleFactor:1,mobile:width<768});
    await checkDisabled(width,"/");
    const hero=await evaluate(`(() => {
      const image=document.querySelector('picture img');
      return { current:image?.currentSrc, priority:image?.fetchPriority,
        requests:performance.getEntriesByType('resource').filter(r=>/hero-airport-/.test(r.name)).map(r=>r.name) };
    })()`);
    assert.match(hero.current??"",width<640?/hero-airport-mobile-.*\.webp$/:/hero-airport-desktop-.*\.webp$/);
    assert.equal(hero.priority,"high");
    assert.deepEqual([...new Set(hero.requests)],[hero.current],"only selected hero asset may be requested");
    console.log("PASS responsive hero",width,hero);
    await checkDisabled(width,"/search?from=untrusted&to=untrusted&pax=2&bags=2");
  }
  // Verify hydration, not just SSR: router Link navigation must preserve the document.
  await evaluate("window.__arfBrowserSentinel=123");
  await until(async()=>{
    await evaluate("document.querySelector('a[aria-label=\"AirportRideFinder home\"]')?.click()");
    return await evaluate("location.pathname === '/' && window.__arfBrowserSentinel===123");
  },"hydrated client navigation",5000);
  console.log("PASS client-side navigation without full page reload");
  // Each route has its own explicit disabled-state copy. Do not accept a
  // generic "disabled" elsewhere in the page as evidence of provider isolation.
  for(const [path,disabledMessage] of [
    ["/alps-preview",/Sandbox preview is disabled until ALPS2ALPS_SANDBOX_PREVIEW_ENABLED=true/],
    ["/gettransfer-preview",/GetTransfer private preview is disabled until GETTRANSFER_SANDBOX_PREVIEW_ENABLED=true/],
    ["/gettransfer-production-preview",/Production preview is off\. GETTRANSFER_PRODUCTION_PREVIEW_ENABLED=true/],
    ["/intui-preview",/This preview is disabled\./],
    ["/transferise-preview",/Transferise preview is disabled\. Set TRANSFERISE_SANDBOX_PREVIEW_ENABLED=true/],
    ["/transferise-production-preview",/Transferise preview is disabled\. Set TRANSFERISE_PRODUCTION_PREVIEW_ENABLED=true/],
  ]){
    await navigate(path);
    const result=await evaluate("({text:document.body.innerText,robots:document.querySelector('meta[name=robots]')?.content,forms:document.querySelectorAll('main form').length})");
    assert.match(result.text,disabledMessage,path);
    assert.equal(result.forms,0,path+" must not expose authentication or quote forms");
    assert.match(result.robots,/noindex/i,path);
    console.log("PASS disabled preview",path);
  }
  await navigate("/browser-regression-not-found",404);
  assert.match(await evaluate("document.body.innerText"),/Page not found/);
  // Canonical origin consent UI and real browser navigation with fake Google tag.
  canonicalTest=true;
  async function publicNavigate(path) {
    await drainNetwork();
    const target=publicOrigin+path;
    const result=await cdp("Page.navigate",{url:target});
    assert.equal(result.errorText,undefined);
    await until(async()=>documentResponses.has(result.loaderId)&&await evaluate("document.readyState === 'complete' && location.href === "+JSON.stringify(target)),"canonical "+path,20000);
    assert.equal(documentResponses.get(result.loaderId).status,200);
    await drainNetwork();
  }
  // Only synthetic browser data. Do not dump the URL query, HTML, cookies,
  // storage values, provider tokens or analytics event payloads into CI logs.
  async function consentSnapshot(stage) {
    const details=await evaluate("(" + (() => {
      const inspect=el=>{
        const r=el.getBoundingClientRect(), style=getComputedStyle(el);
        const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return {label:el.textContent.trim(), connected:el.isConnected, disabled:el.disabled,
          rect:{x:r.x,y:r.y,width:r.width,height:r.height},
          display:style.display,visibility:style.visibility,pointerEvents:style.pointerEvents,
          hitTag:hit?.tagName??null,hitClass:typeof hit?.className==="string"?hit.className.slice(0,160):null,
          hitInside:!!hit&&el.contains(hit)};
      };
      const buttons=[...document.querySelectorAll("button")].filter(el=>
        ["Cookie settings","Manage","Reject","Accept","Back","Cancel"].includes(el.textContent.trim()));
      return {path:location.pathname,origin:location.origin,readyState:document.readyState,
        viewport:{width:innerWidth,height:innerHeight,scrollX,scrollY,documentHeight:document.documentElement.scrollHeight},
        buttons:buttons.map(inspect),
        panel:!!document.querySelector('[aria-label="Analytics privacy preferences"]'),
        homeLink:!!document.querySelector('a[aria-label="AirportRideFinder home"]'),
        footer:!!document.querySelector("footer"),
        rootError:document.body.innerText.includes("This page didn't load"),
        tagLoaded:window.__arfMockTagLoaded===true,
        disabled:window["ga-disable-G-Y7CJTR9LW1"]===true,
        csp:(window.__arfCspEvents||[]).map(e=>({disposition:e.disposition,directive:e.directive}))};
    }).toString()+")()");
    console.log("CONSENT_DIAGNOSTIC "+JSON.stringify({stage,tagLoads,exceptionCount:exceptions.length,
      pendingRequests:networkInFlight.size,pendingInterceptions:interceptPending.size,
      recentResponses:canonicalResponses.slice(-12),boundaryErrors:boundaryErrors.slice(-6),...details}));
  }
  const visible=label=>evaluate("[...document.querySelectorAll('button')].some(el=>el.textContent.trim()==="+JSON.stringify(label)+" && el.isConnected && !el.disabled && el.getClientRects().length>0)");
  // Wait for the mounted, visible control after each route transition. Use
  // a real browser pointer click rather than a silent optional DOM click.
  async function button(label) {
    const selector="[...document.querySelectorAll('button')].find(el=>el.textContent.trim()==="+JSON.stringify(label)+" && el.isConnected && !el.disabled && el.getClientRects().length>0)";
    let point;
    try {
      point=await until(async()=>evaluate("(()=>{const el="+selector+";if(!el)return null;el.scrollIntoView({block:'center',inline:'center'});const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return el.contains(document.elementFromPoint(x,y))?{x,y}:null;})()"),"clickable "+label);
    } catch(error) {
      await consentSnapshot("not clickable: "+label);
      throw error;
    }
    await cdp("Input.dispatchMouseEvent",{type:"mouseMoved",...point});
    await cdp("Input.dispatchMouseEvent",{type:"mousePressed",...point,button:"left",clickCount:1});
    await cdp("Input.dispatchMouseEvent",{type:"mouseReleased",...point,button:"left",clickCount:1});
  }
  async function openPreferences(label) {
    // A navigation can replace a control between locating and clicking it.
    // Retry only while the preference panel is still closed; never repeat
    // acceptance or rejection actions. Report a missing panel as failure.
    for(let attempt=0;attempt<3;attempt++){
      if(await visible("Reject"))return;
      await drainNetwork();
      await button("Cookie settings");
      try { await until(()=>visible("Reject"),label,2000); return; }
      catch(error){await consentSnapshot(label+" attempt "+(attempt+1));if(attempt===2)throw error;}
    }
  }
  const queued=()=>evaluate("(window.dataLayer||[]).map(entry=>Array.from(entry))");
  await publicNavigate("/");
  await until(()=>visible("Manage"),"hydrated consent controls");
  assert.equal(await visible("Accept"),true);
  assert.equal(await visible("Reject"),false);
  assert.equal(tagLoads,0);
  assert.deepEqual(await queued(),[]);
  await button("Manage");
  await until(()=>visible("Reject"),"manage opens preferences");
  assert.equal(tagLoads,0);
  assert.deepEqual(await queued(),[]);
  await button("Back");
  await until(()=>visible("Manage"),"back returns to initial notice");
  assert.equal(tagLoads,0);
  await button("Manage");
  await until(()=>visible("Reject"),"manage opens preferences again");
  await button("Reject");
  await until(async()=>!(await visible("Reject")),"consent rejection");
  await drainNetwork();
  assert.equal(tagLoads,0);
  await publicNavigate("/search?fromq=ARF_PRIVATE_ADDRESS&toq=ARF_PRIVATE_DESTINATION");
  await until(()=>visible("Cookie settings"),"saved rejection");
  assert.equal(await visible("Accept"),false);
  assert.equal(tagLoads,0);
  await consentSnapshot("before reopening on search");
  await openPreferences("reopened preferences");
  await consentSnapshot("reopened on search");
  assert.equal(await visible("Accept"),true);
  await button("Accept");
  await until(()=>evaluate("window.__arfMockTagLoaded===true"),"stub tag loaded");
  assert.equal(tagLoads,1);
  let commands=await queued();
  assert.equal(commands.filter(c=>c[0]==="event"&&c[1]==="page_view").length,1);
  assert.equal(commands.find(c=>c[0]==="event")?.[2]?.page_location,publicOrigin+"/search");
  assert.doesNotMatch(JSON.stringify(commands),/ARF_PRIVATE_ADDRESS|ARF_PRIVATE_DESTINATION/);
  await evaluate("window.__arfAnalyticsSentinel=123;document.querySelector('a[aria-label=\"AirportRideFinder home\"]')?.click()");
  await until(()=>evaluate("location.pathname==='/' && window.__arfAnalyticsSentinel===123"),"consented SPA navigation");
  await until(async()=> (await queued()).filter(c=>c[0]==="event"&&c[1]==="page_view").length===2,"second page view");
  assert.equal(tagLoads,1);
  await drainNetwork();
  await consentSnapshot("after navigation to home");
  assert.equal(await evaluate("document.body.innerText.includes(\"This page didn't load\")"),false,"canonical navigation failed; inspect CONSENT_DIAGNOSTIC");
  assert.ok(canonicalResponses.every(r=>r.status<400),"canonical local relay returned an HTTP error");
  const navigationRpc=canonicalResponses.filter(r=>r.rpc);
  assert.ok(navigationRpc.length>0,"navigation must exercise real same-origin RPC");
  assert.ok(navigationRpc.every(r=>r.fetchSite==="same-origin" && r.status===200),
    "actual Chromium same-origin metadata and successful RPC required");
  await openPreferences("withdraw preferences");
  await consentSnapshot("withdraw panel opened");
  await button("Reject");
  await until(()=>evaluate("window['ga-disable-G-Y7CJTR9LW1']===true"),"measurement disabled");
  await publicNavigate("/search?fromq=ARF_PRIVATE_ADDRESS");
  await until(()=>visible("Cookie settings"),"withdrawal persisted");
  assert.equal(tagLoads,1);
  assert.deepEqual(await queued(),[]);
  await publicNavigate("/intui-preview");
  assert.equal(await visible("Cookie settings"),false);
  assert.equal(tagLoads,1);
  await drainNetwork();
  assert.ok((await evaluate("window.__arfCspEvents||[]")).every(e=>e.disposition!=="enforce"));
  canonicalTest=false;
  console.log("PASS canonical browser consent, no tag before opt-in, sanitized SPA page views, persisted withdrawal, no real Google traffic");

  // Measure the actual managed build, not a development server. This is a
  // controlled loopback lab baseline, NOT Lighthouse/CrUX or deployed TTFB.
  // Cache disabled; warm server; Google Fonts CSS replaced by the interceptor.
  const observerSource = (() => {
    window.__arfPerformance = { lcp: null, lcpElement: null, shifts: [], tasks: [] };
    for (const type of ["largest-contentful-paint", "layout-shift", "longtask"]) {
      if (!PerformanceObserver.supportedEntryTypes.includes(type)) continue;
      const observer = new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          const m = window.__arfPerformance;
          if (type === "largest-contentful-paint") {
            m.lcp = e.startTime;
            m.lcpElement = e.element?.tagName ?? null;
          } else if (type === "layout-shift" && !e.hadRecentInput) {
            m.shifts.push({ time:e.startTime, value:e.value });
          } else if (type === "longtask") {
            m.tasks.push({ time:e.startTime, duration:e.duration });
          }
        }
      });
      observer.observe({type,buffered:true});
    }
  }).toString();
  await cdp("Page.addScriptToEvaluateOnNewDocument",{source:"("+observerSource+")()"});
  const profiles=[
    {name:"desktop",width:1440,height:900,mobile:false,cpu:1,latency:0,down:-1,up:-1},
    {name:"mobile",width:390,height:844,mobile:true,cpu:4,latency:150,down:200000,up:93750},
  ];
  const readPerformance = (() => {
    const n=performance.getEntriesByType("navigation")[0];
    const paints=performance.getEntriesByType("paint");
    const p=window.__arfPerformance;
    const fcp=paints.find(e=>e.name==="first-contentful-paint")?.startTime ?? null;
    if(!n || !p)return null;
    let cls=0, session=0, first=-Infinity,last=-Infinity;
    for(const shift of p.shifts){
      if(shift.time-last>1000 || shift.time-first>5000){session=0;first=shift.time;}
      session+=shift.value;last=shift.time;cls=Math.max(cls,session);
    }
    const local=performance.getEntriesByType("resource").filter(e=>e.name.startsWith(location.origin+"/"));
    const types={js:0,css:0,image:0,other:0};
    const resources=local.map(e=>{
      const path=new URL(e.name).pathname;
      const type=/\.m?js$/i.test(path)?"js":/\.css$/i.test(path)?"css":/\.(avif|webp|jpe?g|png|gif|svg|ico)$/i.test(path)?"image":"other";
      types[type]+=e.encodedBodySize;
      return {path,type,encodedBytes:e.encodedBodySize,decodedBytes:e.decodedBodySize,durationMs:Math.round(e.duration)};
    });
    return {ttfbMs:n.responseStart-n.requestStart, fcpMs:fcp,lcpMs:p.lcp,lcpElement:p.lcpElement,
      cls,domContentLoadedMs:n.domContentLoadedEventEnd,loadMs:n.loadEventEnd,
      longTaskCount:p.tasks.length,longTaskBlockingMs:p.tasks.reduce((sum,e)=>sum+Math.max(0,e.duration-50),0),
      documentBytes:n.encodedBodySize,resourceCount:local.length,encodedBytes:types,
      topResources:resources.sort((a,b)=>b.encodedBytes-a.encodedBytes).slice(0,8)};
  }).toString();
  const median = values => {
    const sorted=values.filter(v=>typeof v==="number"&&Number.isFinite(v)).sort((a,b)=>a-b);
    if(!sorted.length)return null;
    return sorted[Math.floor(sorted.length/2)];
  };
  for(const profile of profiles){
    await cdp("Emulation.setDeviceMetricsOverride",{width:profile.width,height:profile.height,deviceScaleFactor:1,mobile:profile.mobile});
    await cdp("Emulation.setCPUThrottlingRate",{rate:profile.cpu});
    await cdp("Network.emulateNetworkConditions",{offline:false,latency:profile.latency,downloadThroughput:profile.down,uploadThroughput:profile.up});
    const samples={"/":[],"/search":[]};
    for(let iteration=1;iteration<=3;iteration++){
      for(const path of ["/","/search"]){
        await navigate(path+"?arf_perf="+profile.name+"-"+iteration,200,45000);
        // Allow buffered paint observations and hydration to settle; this is
        // a fixed post-load observation window, not field Core Web Vitals.
        await sleep(2000);
        const m=await evaluate("("+readPerformance+")()");
        assert.ok(m && m.documentBytes>0 && m.resourceCount>0 && m.loadMs>0,"performance sample incomplete");
        assert.ok(Number.isFinite(m.fcpMs)&&m.fcpMs>0,"FCP observation missing");
        samples[path].push(m);
        console.log("PERF_SAMPLE "+JSON.stringify({profile:profile.name,path,iteration,...m}));
      }
    }
    for(const [path,rows] of Object.entries(samples)){
      const metrics=["ttfbMs","fcpMs","lcpMs","cls","domContentLoadedMs","loadMs","longTaskCount","longTaskBlockingMs","documentBytes","resourceCount"];
      const medians=Object.fromEntries(metrics.map(key=>[key,median(rows.map(r=>r[key]))]));
      const encodedBytes=Object.fromEntries(["js","css","image","other"].map(key=>[key,median(rows.map(r=>r.encodedBytes[key]))]));
      console.log("PERF_BASELINE "+JSON.stringify({profile:profile.name,path,samples:rows.length,
        lcpSamples:rows.filter(r=>Number.isFinite(r.lcpMs)).length,medians,encodedBytes}));
    }
  }
  await cdp("Emulation.setCPUThrottlingRate",{rate:1});
  await cdp("Network.emulateNetworkConditions",{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
  console.log("PASS controlled performance baseline (informational timings; no artificial timing thresholds)");
  await drainNetwork();
  assert.deepEqual(exceptions,[],"uncaught browser exceptions");
  assert.deepEqual(badResponses,[],"failed same-origin subresources");
  const confirmedCancelled=interceptErrors.filter(e=>
    e.message==="Invalid InterceptionId."&&(e.allowedLocal||e.stubFont)&&
    e.networkId!==null&&cancelledNetworkRequests.has(e.networkId));
  const unresolved=interceptErrors.filter(e=>!confirmedCancelled.includes(e));
  console.log("INTERCEPTION_SUMMARY "+JSON.stringify({confirmedCancelled,unresolved}));
  assert.deepEqual(unresolved,[],"unexplained network interception errors");
  assert.deepEqual(external,[],"unexpected external page requests (blocked before network)");
  const finalEvents=await evaluate("window.__arfCspEvents || []");
  for(const event of finalEvents)assert.notEqual(event.disposition,"enforce","final enforced CSP violation: "+event.directive);
  console.log("CSP report-only observations (document snapshots)",JSON.stringify(Object.fromEntries(observedCsp)));
  console.log("PASS 404, no uncaught exceptions, no failed local resources, no external supplier traffic");
} finally {
  ws?.close();
  for(const child of children.reverse())await stop(child);
  if(tlsProxy){tlsProxy.closeAllConnections();await new Promise(resolve=>tlsProxy.close(resolve));}
  // Chromium subprocesses can finish flushing cache after the parent exits.
  // Retry transient filesystem races, but still fail if cleanup cannot finish.
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
  console.log("PASS temporary Chromium profile cleanup");
}
