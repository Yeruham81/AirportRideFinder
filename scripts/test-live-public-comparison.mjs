// One-shot live public UI verification. No booking clicks or writes.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { resolve4 } from "node:dns/promises";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import ts from "typescript";
import { toJSONAsync, fromCrossJSON } from "seroval";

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
  ["/api/resource/routes",2],
  ["/api/public/v1/locations/search",2],
]);
// Discover the exact three public RPC IDs from the matching local build.
const wanted=new Map([["getLiveSearchAvailability",4],["getLiveTransferisePlaces",6],["searchLiveTransferise",2]]);
const ids=new Map();
function inspect(source){
  const tree=ts.createSourceFile("compiled.mjs",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const key=n=>ts.isIdentifier(n)||ts.isStringLiteral(n)?n.text:null;
  function visit(n){
    if(ts.isPropertyAssignment(n)&&ts.isObjectLiteralExpression(n.initializer)){
      const id=key(n.name);
      const fn=n.initializer.properties.find(p=>ts.isPropertyAssignment(p)&&key(p.name)==="functionName");
      if(id&&fn&&ts.isStringLiteral(fn.initializer))for(const name of wanted.keys()){
        const x=fn.initializer.text;
        if(x===name||x.startsWith(name+"_")||x.startsWith(name+"$")){
          assert.ok(!ids.has(id)||ids.get(id)===name,"ambiguous RPC ID");ids.set(id,name);
        }
      }
    }
    ts.forEachChild(n,visit);
  }
  visit(tree);
}
async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const p=join(dir,entry.name);
    if(entry.isDirectory())await walk(p);
    else if(entry.isFile()&&/\.m?js$/.test(p)){
      const source=await readFile(p,"utf8");
      if(source.includes("functionName")&&[...wanted.keys()].some(n=>source.includes(n)))inspect(source);
    }
  }
}
await walk("hostinger-dist/server");
assert.equal(ids.size,3,"exact public RPC IDs");
assert.equal(new Set(ids.values()).size,3);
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
  let next=0,phase="home",docStatus=null,mainFrameId=null,challengePosts=0;
  const rpcCounts=new Map();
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
      if(m.params.type==="Document"&&m.params.frameId===mainFrameId&&u.origin===base&&["/","/search"].includes(u.pathname)){
        docStatus=r.status;observe({type:"Document",path:u.pathname,status:r.status,cdn:r.headers?.server??r.headers?.Server??null});
      }
      if(u.origin===base&&(r.status>=400||u.pathname.startsWith("/_serverFn/")))observe({type:m.params.type,path:u.pathname.startsWith("/_serverFn/")?(ids.get(decodeURIComponent(u.pathname.slice("/_serverFn/".length)))??"unknown RPC"):u.pathname,status:r.status});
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
        if(phase==="done"||request.method!=="GET"||!paths.has(u.pathname)||used>=paths.get(u.pathname))return false;
        if(u.pathname.endsWith("/locations/search")&&!["Antalya Airport","Rixos Downtown"].includes(u.searchParams.get("q")))return false;
        if(u.pathname.endsWith("/transfer-options")&&
          (u.searchParams.get("from")!=="airport-1"||u.searchParams.get("to")!=="resort-11"||
           u.searchParams.get("pc")!=="AIRPORTRIDEFINDER"||u.searchParams.get("adults")!=="2"))return false;
        counts.set(u.pathname,used+1);return true;
      };
      if(u.origin===base && request.method==="GET")action=cdp("Fetch.continueRequest",{requestId});
      // Let the real CDN challenge run normally, only during initial navigation.
      // No bypass, forged token, cookie injection, or generic POST permission.
      else if(phase!=="done"&&u.origin===base&&request.method==="POST"&&
        u.pathname==="/hcdn-cgi/jschallenge-validate"&&!u.search&&challengePosts<3&&
        m.params.frameId===mainFrameId&&docStatus===403){
        challengePosts++;
        action=cdp("Fetch.continueRequest",{requestId});
      }
      else if(u.origin===base&&request.method==="POST"&&u.pathname.startsWith("/_serverFn/")){
        const name=ids.get(decodeURIComponent(u.pathname.slice("/_serverFn/".length)));
        const used=rpcCounts.get(name)??0;
        if(name&&used<wanted.get(name)&&phase!=="done"){
          rpcCounts.set(name,used+1);action=cdp("Fetch.continueRequest",{requestId});
        }else{
          unexpected.push({origin:u.origin,path:"/_serverFn/[not allowed]",method:request.method});
          action=cdp("Fetch.failRequest",{requestId,errorReason:"BlockedByClient"});
        }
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
  const date=new Date(Date.now()+21*86400000).toISOString().slice(0,10);
  async function navigate(url){
    docStatus=null;
    const nav=await cdp("Page.navigate",{url});
    assert.ok(!nav.errorText,"navigation failed: "+nav.errorText);
  }
  async function state(){
    return evaluate("({origin:location.origin,ready:document.readyState,enabled:!!document.querySelector('form[aria-label=\\\"Search airport transfers\\\"] fieldset:not(:disabled)'),locked:document.body?.innerText.includes('Live search is being prepared')??false,results:!!document.querySelector('[aria-label=\\\"Transfer search results\\\"]'),responses:document.querySelector('[aria-label=\\\"Provider responses\\\"]')?.innerText??'',alerts:[...document.querySelectorAll('[role=alert]')].map(e=>e.innerText.slice(0,200)),offers:[...document.querySelectorAll('[data-testid=live-offer]')].map(e=>({provider:e.dataset.provider,text:e.innerText.slice(0,250),bookingHost:e.querySelector('a[rel~=sponsored]')?new URL(e.querySelector('a[rel~=sponsored]').href).hostname:null}))})");
  }
  try {
    await navigate(base+"/");
    await until(async()=>{const v=await state();return docStatus===200&&v.origin===base&&v.enabled&&!v.locked;},"public search enabled",60000);
    console.log("HOME_ENABLED",JSON.stringify(await state()));
    // Alps public UI was already verified in run #1. Only diagnose Transferise.
    phase="transferise";
    const placesId=[...ids].find(([,name])=>name==="getLiveTransferisePlaces")[0];
    async function places(query){
      const payload=JSON.stringify(await toJSONAsync({data:{query}}));
      const endpoint="/_serverFn/"+encodeURIComponent(placesId);
      const reply=await evaluate("(async()=>{const r=await fetch("+JSON.stringify(endpoint)+",{method:'POST',headers:{'content-type':'application/json','accept':'application/json','x-tsr-serverfn':'true'},body:"+JSON.stringify(payload)+"});return {status:r.status,type:r.headers.get('content-type'),body:await r.text()};})()");
      let value;
      try{value=fromCrossJSON(JSON.parse(reply.body),{}).result;}catch{}
      const records=value?.kind==="ok"&&Array.isArray(value.places)?value.places:[];
      console.log("TRANSFERISE_PLACES",JSON.stringify({query,httpStatus:reply.status,contentType:reply.type,kind:value?.kind??"unreadable",code:["unavailable","forbidden","rate_limited","invalid"].includes(value?.code)?value.code:null,count:records.length,places:records.slice(0,35).map(p=>({id:p.id,name:p.name,kind:p.kind,iata:p.iata,timeZone:p.timeZone}))}));
      return {kind:value?.kind,code:value?.code,records};
    }
    const from=await places("Antalya Airport");
    const to=await places("Rixos Downtown");
    assert.equal(from.kind,"ok","pickup autocomplete failed: "+from.code);
    assert.equal(to.kind,"ok","destination autocomplete failed: "+to.code);
    const airports=from.records.filter(p=>p.kind==="airport"&&(p.iata==="AYT"||/^Antalya Airport(?: \(AYT\))?$/i.test(p.name)));
    const hotels=to.records.filter(p=>p.kind==="hotel"&&/^Rixos Downtown(?: Antalya)?(?: Hotel)?$/i.test(p.name));
    assert.equal(airports.length,1,"unique verified Antalya airport");
    assert.equal(hotels.length,1,"unique verified Rixos hotel");
    const pickup=airports[0],destination=hotels[0];
    const params={from:"transferise|"+pickup.id,to:"transferise|"+destination.id,fromq:"Antalya Airport",toq:"Rixos Downtown",tz:pickup.timeZone??"Europe/Istanbul"};
    await navigate(base+"/search?"+new URLSearchParams({...params,date,time:"14:00",pax:"2",bags:"2",currency:"EUR"}));
    let report;
    try{
      await until(async()=>{report=await state();return docStatus===200&&report.origin===base&&report.results&&report.offers.some(o=>o.provider==="transferise"&&o.bookingHost);},"Transferise public offers and booking links",40000);
    }finally{
      report=await state();
      console.log("LIVE_SEARCH",JSON.stringify({provider:"transferise",date,...report}));
    }
    phase="done";
    assert.deepEqual(unexpected,[],"unexpected requests");
    assert.deepEqual(interceptErrors,[],"interception errors");
    console.log("PASS Transferise live public search using actual returned place IDs; no booking clicks");
  }finally{
    console.log("LIVE_NETWORK",JSON.stringify({counts:Object.fromEntries(counts),rpcCounts:Object.fromEntries(rpcCounts),pageNetwork,challengePosts,network,unexpected,interceptErrors}));
  }
}finally{
  ws?.close();
  if(chrome.pid&&chrome.exitCode===null&&chrome.signalCode===null){
    const exited=once(chrome,"exit");chrome.kill("SIGTERM");
    if(!await Promise.race([exited.then(()=>true),sleep(2000).then(()=>false)])){chrome.kill("SIGKILL");await exited;}
  }
  await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:150});
}
