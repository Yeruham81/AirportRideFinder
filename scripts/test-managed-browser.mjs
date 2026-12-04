// Stage 5a: exercise the exact built managed Node app in real Chromium.
// No new package dependency; use Node 24 WebSocket and Chrome DevTools Protocol.
// Browser egress is blocked; font CSS is replaced by an empty stylesheet.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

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
Object.assign(env,{NODE_ENV:"production",ARF_MANAGED_NODE:"false",HOST:"127.0.0.1",NITRO_HOST:"127.0.0.1",PORT:String(port),NITRO_PORT:String(port)});
let ws;
try {
  launch(process.execPath,["hostinger-start.js"],env);
  await until(async()=>{const r=await fetch(base,{signal:AbortSignal.timeout(1000)});await r.text();return r.ok;},"managed server");
  launch(process.env.CHROME_BIN||"google-chrome",["--headless=new","--no-sandbox","--disable-dev-shm-usage",
    "--disable-background-networking","--no-first-run","--no-default-browser-check",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--no-proxy-server",
    "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],process.env);
  const debugPort=await until(async()=>Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"Chromium debugging port");
  const pages=await (await fetch("http://127.0.0.1:"+debugPort+"/json/list")).json();
  const page=pages.find(x=>x.type==="page");
  assert.ok(page?.webSocketDebuggerUrl);
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await once(ws,"open");
  let next=0;
  const pending=new Map(),exceptions=[],external=[],badResponses=[],interceptErrors=[];
  let documentStatus=null;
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
    if(m.method==="Network.responseReceived"){
      const r=m.params.response;
      if(m.params.type==="Document")documentStatus=r.status;
      if(r.url.startsWith(base+"/")&&r.status>=400&&m.params.type!=="Document")badResponses.push([new URL(r.url).pathname,r.status]);
    }
    if(m.method==="Fetch.requestPaused"){
      const {requestId,request}=m.params;
      let action;
      if(new URL(request.url).origin===base)action=cdp("Fetch.continueRequest",{requestId});
      else if(new URL(request.url).origin==="https://fonts.googleapis.com"){
        action=cdp("Fetch.fulfillRequest",{requestId,responseCode:200,responseHeaders:[{name:"Content-Type",value:"text/css"}],body:""});
      }else{
        external.push(new URL(request.url).origin);
        action=cdp("Fetch.failRequest",{requestId,errorReason:"BlockedByClient"});
      }
      action.catch(e=>interceptErrors.push(e.message));
    }
  });
  await cdp("Page.enable");await cdp("Runtime.enable");await cdp("Network.enable");
  await cdp("Network.setCacheDisabled",{cacheDisabled:true});
  await cdp("Fetch.enable",{patterns:[{urlPattern:"*"}]});
  async function evaluate(expression) {
    const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
    return r.result.value;
  }
  async function navigate(path,status=200) {
    documentStatus=null;
    const r=await cdp("Page.navigate",{url:base+path});
    assert.equal(r.errorText,undefined);
    await until(async()=>documentStatus!==null&&await evaluate("document.readyState === 'complete' && location.pathname === "+JSON.stringify(path.split("?")[0])),"load "+path);
    assert.equal(documentStatus,status,path+" HTTP status");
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
  await sleep(250);
  assert.deepEqual(exceptions,[],"uncaught browser exceptions");
  assert.deepEqual(badResponses,[],"failed same-origin subresources");
  assert.deepEqual(interceptErrors,[],"network interception errors");
  assert.deepEqual(external,[],"unexpected external page requests (blocked before network)");
  console.log("PASS 404, no uncaught exceptions, no failed local resources, no external supplier traffic");
} finally {
  ws?.close();
  for(const child of children.reverse())await stop(child);
  await rm(profile,{recursive:true,force:true});
}
