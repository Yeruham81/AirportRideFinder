// One-shot browser CORS verification. Never called by regular CI or deployed.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { resolve4 } from "node:dns/promises";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { build } from "vite";

const base="https://www.airportridefinder.com";
const supplier="https://booking.alps2alps.com";
// Use public CDN DNS IPv4, not the hosting origin. Preserve TLS/SNI and CORS.
const hostname=new URL(base).hostname;
const addresses=await resolve4(hostname);
assert.ok(addresses.length,"no public IPv4 DNS record");
const address=addresses[0];
const preflight=spawnSync("curl",["--ipv4","--noproxy","*","--silent","--show-error",
  "--connect-timeout","8","--max-time","20","--resolve",hostname+":443:"+address,
  "--dump-header","-","--output","/dev/null",base+"/"],{encoding:"utf8",timeout:25000});
const preflightHeaders=preflight.stdout??"";
const preflightStatus=Number(preflightHeaders.match(/^HTTP\/\S+\s+(\d{3})/im)?.[1]??0);
const preflightCdn=/^server:\s*hcdn\s*$/im.test(preflightHeaders)&&/^x-hcdn-request-id:\s*\S+/im.test(preflightHeaders);
console.log("HTTPS_PREFLIGHT",JSON.stringify({family:4,status:preflightStatus,cdn:preflightCdn,exit:preflight.status,error:preflight.stderr?.trim()||null}));
assert.equal(preflight.status,0,"production IPv4 HTTPS preflight failed");
assert.equal(preflightStatus,200,"production preflight HTTP status");
assert.ok(preflightCdn,"preflight must traverse Hostinger CDN");
const paths=new Map([
  ["/api/resource/routes",1],
  ["/api/public/v1/locations/search",1],
  ["/api/public/v1/transfer-options",2],
]);
const result=await build({
  configFile:false,resolve:{alias:{"@":resolve("src")}},
  build:{write:false,minify:false,target:"es2022",lib:{
    entry:resolve("src/providers/alps2alps/public-quote.ts"),name:"ARFAlpsProbe",formats:["iife"],
  }},
});
const output=(Array.isArray(result)?result:[result]).flatMap(r=>r.output??[]);
const chunk=output.find(r=>r.type==="chunk"&&r.isEntry);
assert.ok(chunk?.code,"public client bundle missing");
const profile=await mkdtemp(join(tmpdir(),"arf-cors-"));
const chrome=spawn(process.env.CHROME_BIN||"google-chrome",["--headless=new","--no-sandbox","--disable-dev-shm-usage",
  "--disable-background-networking","--no-first-run","--no-default-browser-check",
  "--host-resolver-rules=MAP "+hostname+" "+address+", EXCLUDE localhost",
  "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],
  {stdio:["ignore","ignore","inherit"]});
chrome.on("error",e=>console.error("Chrome start:",e.message));
let ws;
async function until(fn,label,ms=20000){
  const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e;}await sleep(100);}
  throw Error("Timed out: "+label+(last?" ("+last.message+")":""));
}
try {
  const port=await until(async()=>Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"DevTools port");
  const pages=await (await fetch("http://127.0.0.1:"+port+"/json/list")).json();
  const page=pages.find(x=>x.type==="page");assert.ok(page?.webSocketDebuggerUrl);
  ws=new WebSocket(page.webSocketDebuggerUrl);await once(ws,"open");
  let next=0,phase="locked",docStatus=null,mainFrameId=null,challengePosts=0;
  const pageRequests=new Map(),pageNetwork=[];
  const observe=(item)=>{if(pageNetwork.length<80)pageNetwork.push(item);};
  const pending=new Map(),counts=new Map(),network=[],unexpected=[],interceptErrors=[],supplierIds=new Map();
  function cdp(method,params={}){
    return new Promise((resolve,reject)=>{
      const id=++next;
      const timeout=setTimeout(()=>{pending.delete(id);reject(Error("CDP timeout: "+method));},65000);
      pending.set(id,{resolve,reject,timeout});ws.send(JSON.stringify({id,method,params}));
    });
  }
  ws.addEventListener("message",event=>{
    const m=JSON.parse(event.data);
    if(m.id){
      const p=pending.get(m.id);if(!p)return;
      clearTimeout(p.timeout);pending.delete(m.id);
      if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result);return;
    }
    if(m.method==="Network.requestWillBeSent"){
      const u=new URL(m.params.request.url);
      if(u.origin===supplier)supplierIds.set(m.params.requestId,u.pathname);
      if(u.origin===base)pageRequests.set(m.params.requestId,{path:u.pathname,type:m.params.type});
    }
    if(m.method==="Network.responseReceived"){
      const r=m.params.response;
      const u=new URL(r.url);
      if(m.params.type==="Document"&&m.params.frameId===mainFrameId&&u.origin===base&&u.pathname==="/"){
        docStatus=r.status;observe({type:"Document",path:u.pathname,status:r.status,cdn:r.headers?.server??r.headers?.Server??null});
      }
      if(u.origin===base&&r.status>=400)observe({type:m.params.type,path:u.pathname,status:r.status});
      if(u.origin===supplier)network.push({path:u.pathname,httpStatus:r.status});
    }
    if(m.method==="Network.loadingFailed"&&pageRequests.has(m.params.requestId)){
      observe({...pageRequests.get(m.params.requestId),error:m.params.errorText,blockedReason:m.params.blockedReason??null});
    }
    if(m.method==="Network.loadingFailed"&&supplierIds.has(m.params.requestId)){
      network.push({path:supplierIds.get(m.params.requestId),error:m.params.errorText,
        corsError:m.params.corsErrorStatus?.corsError??null,blockedReason:m.params.blockedReason??null});
    }
    if(m.method==="Fetch.requestPaused"){
      const {requestId,request}=m.params,u=new URL(request.url);
      let action;
      const allow=()=>{
        const used=counts.get(u.pathname)??0;
        if(phase!=="probe"||request.method!=="GET"||!paths.has(u.pathname)||used>=paths.get(u.pathname))return false;
        if(u.pathname.endsWith("/locations/search")&&u.searchParams.get("q")!=="Geneva")return false;
        if(u.pathname.endsWith("/transfer-options")&&
          (u.searchParams.get("from")!=="airport-1"||u.searchParams.get("to")!=="resort-11"||
           u.searchParams.get("pc")!=="AIRPORTRIDEFINDER"||u.searchParams.get("adults")!=="2"))return false;
        counts.set(u.pathname,used+1);return true;
      };
      if(u.origin===base && request.method==="GET")action=cdp("Fetch.continueRequest",{requestId});
      // Let the real CDN challenge run normally, only during initial navigation.
      // No bypass, forged token, cookie injection, or generic POST permission.
      else if(phase==="locked"&&u.origin===base&&request.method==="POST"&&
        u.pathname==="/hcdn-cgi/jschallenge-validate"&&!u.search&&challengePosts<3&&
        m.params.frameId===mainFrameId&&docStatus===403){
        challengePosts++;
        action=cdp("Fetch.continueRequest",{requestId});
      }
      else if(u.origin==="https://fonts.googleapis.com")action=cdp("Fetch.fulfillRequest",{requestId,responseCode:200,responseHeaders:[{name:"Content-Type",value:"text/css"}],body:""});
      else if(u.origin===supplier&&allow())action=cdp("Fetch.continueRequest",{requestId});
      else{
        unexpected.push({origin:u.origin,path:u.pathname,method:request.method});
        action=cdp("Fetch.failRequest",{requestId,errorReason:"BlockedByClient"});
      }
      action.catch(e=>interceptErrors.push(e.message));
    }
  });
  await cdp("Page.enable");await cdp("Runtime.enable");await cdp("Network.enable");
  await cdp("Network.setCacheDisabled",{cacheDisabled:true});
  await cdp("Fetch.enable",{patterns:[{urlPattern:"*"}]});
  async function evaluate(expression){
    const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    if(r.exceptionDetails)throw Error(r.exceptionDetails.text);
    return r.result.value;
  }
  mainFrameId=(await cdp("Page.getFrameTree")).frameTree.frame.id;
  const navigation=await cdp("Page.navigate",{url:base+"/"});
  console.log("PAGE_NAVIGATION",JSON.stringify({errorText:navigation.errorText??null,frameMatches:navigation.frameId===mainFrameId}));
  assert.ok(!navigation.errorText,"Chrome navigation failed: "+navigation.errorText);
  let state=null;
  try {
    await until(async()=>{
      state=await evaluate("({origin:location.origin,ready:document.readyState,locked:!!document.body?.innerText.includes('Live search is being prepared')&&!!document.querySelector('form fieldset:disabled')})");
      return docStatus===200&&state.origin===base&&["interactive","complete"].includes(state.ready)&&state.locked;
    },"production locked HTTPS page",60000);
  } finally {
    console.log("PAGE_PREFLIGHT",JSON.stringify({docStatus,state,pageNetwork,challengePosts,unexpected,interceptErrors}));
  }
  assert.deepEqual(unexpected,[],"unexpected requests before probe");
  phase="probe";
  const date=new Date(Date.now()+21*86400000).toISOString().slice(0,10);
  // Execute the same current public client code, bundled in memory, on the
  // actual production document origin. No spoofed Origin or disabled CORS.
  const exercise=(async(api,date)=>{
    const catalog=await api.fetchAlpsRouteCatalog({timeoutMs:12000});
    const locations=await api.fetchAlpsLocations("Geneva",{timeoutMs:12000});
    const quote=await api.fetchAlpsPublicQuote({
      from:"airport-1",to:"resort-11",date,time:"14:00",passengers:2,
      luggage:2,skiBags:0,currency:"EUR",
    },{timeoutMs:12000});
    const safe=r=>({status:r.status,...("httpStatus" in r?{httpStatus:r.httpStatus}:{})});
    return {
      origin:location.origin,date,
      catalog:{...safe(catalog),...(catalog.status==="ok"?{
        activeRouteCount:catalog.catalog.activeRouteCount,
        fixedPairFound:api.alpsCatalogAllowsPair(catalog.catalog,"airport-1","resort-11")
      }:{})},
      locations:{...safe(locations),...(locations.status==="ok"?{
        count:locations.locations.length,genevaFound:locations.locations.some(p=>p.code==="airport-1")
      }:{})},
      quote:{...safe(quote),...(quote.status==="ok"?{
        bagMode:quote.bagMode,offerCount:quote.offers.length,
        pricesMinor:quote.offers.map(o=>o.price.minor),
        validatedVehicleLinkCount:quote.offers.filter(o=>o.actionable&&o.bookingUrl).length,
        validatedQuoteLink:!!quote.quoteUrl,discountPercent:quote.discountPercent
      }:{})}
    };
  }).toString();
  const report=await evaluate("(async()=>{"+chunk.code+"\nreturn ("+exercise+")(ARFAlpsProbe,"+JSON.stringify(date)+");})()");
  phase="done";
  console.log("ALPS_BROWSER_CORS "+JSON.stringify(report));
  console.log("ALPS_NETWORK "+JSON.stringify({counts:Object.fromEntries(counts),network,unexpected,interceptErrors}));
  assert.deepEqual(unexpected,[],"unexpected page requests");
  assert.deepEqual(interceptErrors,[],"request interception errors");
  assert.equal(report.origin,base);
  assert.equal(report.catalog.status,"ok","catalog browser access");
  assert.equal(report.catalog.fixedPairFound,true,"fixed pair absent");
  assert.equal(report.locations.status,"ok","location browser access");
  assert.equal(report.locations.genevaFound,true,"Geneva airport absent");
  assert.equal(report.quote.status,"ok","quote browser access");
  assert.ok(report.quote.offerCount>0&&report.quote.validatedVehicleLinkCount>0);
  assert.equal(counts.get("/api/public/v1/transfer-options"),2,"season and explicit quote");
  console.log("PASS genuine browser CORS, catalog, location and quote on production origin");
}finally{
  ws?.close();
  if(chrome.pid&&chrome.exitCode===null&&chrome.signalCode===null){
    const exited=once(chrome,"exit");chrome.kill("SIGTERM");
    if(!await Promise.race([exited.then(()=>true),sleep(2000).then(()=>false)])){chrome.kill("SIGKILL");await exited;}
  }
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
}
