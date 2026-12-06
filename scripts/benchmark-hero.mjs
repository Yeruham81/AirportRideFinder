// Isolated paired browser lab; no production traffic or supplier credentials.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { mkdtemp, readFile, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
const out=resolve("hero-comparison");
await mkdir(out,{recursive:true});
async function until(fn,label,ms=30000){
  const end=Date.now()+ms;
  while(Date.now()<end){try{const v=await fn();if(v)return v;}catch{}await sleep(100);}
  throw Error("Timed out: "+label);
}
async function freePort(){const s=createServer();s.listen(0,"127.0.0.1");await once(s,"listening");const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function stop(c){if(!c?.pid||c.exitCode!==null||c.signalCode!==null)return;const done=once(c,"exit");c.kill("SIGTERM");if(!await Promise.race([done.then(()=>true),sleep(2000).then(()=>false)])){c.kill("SIGKILL");await done;}}
const all=[];
for(const [label,dir] of [["baseline",process.argv[2]],["candidate",process.argv[3]]]){
  const port=await freePort(),origin="http://127.0.0.1:"+port;
  const profile=await mkdtemp(join(tmpdir(),"arf-hero-"));
  const env={...process.env};
  for(const k of Object.keys(env))if(/^(PUBLIC_TRANSFER_SEARCH_|TRANSFERISE_|ALPS2ALPS_|GETTRANSFER_|INTUI_|ARF_)/.test(k))delete env[k];
  Object.assign(env,{NODE_ENV:"production",HOST:"127.0.0.1",NITRO_HOST:"127.0.0.1",PORT:String(port),NITRO_PORT:String(port)});
  let server,chrome,ws;
  try{
    server=spawn(process.execPath,["hostinger-start.js"],{cwd:resolve(dir),env,stdio:["ignore","ignore","inherit"]});
    await until(async()=>{const r=await fetch(origin,{signal:AbortSignal.timeout(1000)});await r.text();return r.ok;},"server");
    chrome=spawn("google-chrome",["--headless=new","--no-sandbox","--disable-dev-shm-usage","--disable-background-networking","--no-first-run","--no-proxy-server","--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{stdio:["ignore","ignore","inherit"]});
    const debug=await until(async()=>Number((await readFile(join(profile,"DevToolsActivePort"),"utf8")).split("\n")[0]),"Chrome",60000);
    const target=await until(async()=>(await (await fetch("http://127.0.0.1:"+debug+"/json/list")).json()).find(x=>x.type==="page"&&x.webSocketDebuggerUrl),"target");
    ws=new WebSocket(target.webSocketDebuggerUrl);await once(ws,"open");
    let id=0;const pending=new Map();
    function cdp(method,params={}){return new Promise((resolve,reject)=>{const i=++id;const timer=setTimeout(()=>{pending.delete(i);reject(Error("CDP "+method));},15000);pending.set(i,{resolve,reject,timer});ws.send(JSON.stringify({id:i,method,params}));});}
    ws.addEventListener("message",e=>{const m=JSON.parse(e.data);if(m.id){const p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);if(m.error)p.reject(Error(m.error.message));else p.resolve(m.result);}
      if(m.method==="Fetch.requestPaused"){const {requestId,request}=m.params;let u=new URL(request.url);let op=u.origin===origin?cdp("Fetch.continueRequest",{requestId}):u.hostname==="fonts.googleapis.com"?cdp("Fetch.fulfillRequest",{requestId,responseCode:200,responseHeaders:[{name:"Content-Type",value:"text/css"}],body:""}):cdp("Fetch.failRequest",{requestId,errorReason:"BlockedByClient"});op.catch(()=>{});}
    });
    async function ev(expression){const r=await cdp("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;}
    await cdp("Page.enable");await cdp("Runtime.enable");await cdp("Network.enable");await cdp("Fetch.enable",{patterns:[{urlPattern:"*"}]});
    await cdp("Network.setCacheDisabled",{cacheDisabled:true});
    await cdp("Page.addScriptToEvaluateOnNewDocument",{source:"window.__lab={lcp:null,cls:0};new PerformanceObserver(list=>{for(const e of list.getEntries())window.__lab.lcp={ms:e.startTime,element:e.element?.tagName,url:e.url};}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__lab.cls+=e.value;}).observe({type:'layout-shift',buffered:true});"});
    for(const p of [{name:"mobile",width:390,height:844,dpr:2,cpu:4,latency:150,down:200000,up:93750},{name:"desktop",width:1440,height:900,dpr:1,cpu:1,latency:40,down:1250000,up:625000}]){
      await cdp("Emulation.setDeviceMetricsOverride",{width:p.width,height:p.height,deviceScaleFactor:p.dpr,mobile:p.name==="mobile"});
      await cdp("Emulation.setCPUThrottlingRate",{rate:p.cpu});
      await cdp("Network.emulateNetworkConditions",{offline:false,latency:p.latency,downloadThroughput:p.down,uploadThroughput:p.up});
      for(let i=0;i<3;i++){
        await cdp("Page.navigate",{url:"about:blank"});
        await until(()=>ev("location.href==='about:blank'"),"blank");
        await cdp("Network.clearBrowserCache");
        await cdp("Page.navigate",{url:origin+"/"});
        await until(()=>ev("location.href==="+JSON.stringify(origin+"/")+" && document.readyState==='complete' && !!document.querySelector('main section img')?.naturalWidth"),"homepage");
        await sleep(2000);
        const metrics=await ev("(()=>{const image=document.querySelector('main section img');const rs=performance.getEntriesByType('resource').filter(r=>r.name.includes('/hero-airport-'));return {lcp:window.__lab.lcp,cls:window.__lab.cls,fcp:performance.getEntriesByName('first-contentful-paint')[0]?.startTime,current:image.currentSrc,priority:image.fetchPriority,box:image.getBoundingClientRect().toJSON(),hero:rs.map(r=>({url:r.name,transfer:r.transferSize,body:r.encodedBodySize,duration:r.duration})),overflow:document.documentElement.scrollWidth-innerWidth};})()");
        assert.ok(metrics.lcp?.ms>0&&metrics.fcp>0,"missing paint measurements");
        assert.equal(metrics.priority,"high");
        assert.ok(metrics.overflow<=1);
        assert.equal(metrics.hero.length,1,"duplicate hero transfer");
        assert.equal(metrics.hero[0].url,metrics.current);
        assert.ok(metrics.hero[0].body>0&&metrics.hero[0].transfer>0);
        if(label==="candidate"){assert.match(metrics.current,p.name==="mobile"?/hero-airport-mobile-.*\.webp$/:/hero-airport-desktop-.*\.webp$/);assert.equal(metrics.hero[0].body,p.name==="mobile"?75386:80352);}
        else assert.match(metrics.current,/hero-airport-.*\.jpg$/);
        const row={label,profile:p.name,run:i+1,...metrics};all.push(row);console.log("HERO_BENCH "+JSON.stringify(row));
        if(i===1){const shot=await cdp("Page.captureScreenshot",{format:"png",captureBeyondViewport:false});await writeFile(join(out,label+"-"+p.name+".png"),Buffer.from(shot.data,"base64"));}
        await writeFile(join(out,"measurements.json"),JSON.stringify(all,null,2));
      }
    }
  } finally {ws?.close();await stop(chrome);await stop(server);await rm(profile,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
}
function median(a){return a.sort((a,b)=>a-b)[Math.floor(a.length/2)];}
for(const profile of ["mobile","desktop"]){const stats={};for(const label of ["baseline","candidate"]){const a=all.filter(x=>x.label===label&&x.profile===profile);stats[label]={lcpMs:median(a.map(x=>x.lcp.ms)),fcpMs:median(a.map(x=>x.fcp)),cls:median(a.map(x=>x.cls)),imageBytes:median(a.map(x=>x.hero[0].body)),transferBytes:median(a.map(x=>x.hero[0].transfer))};}console.log("HERO_MEDIANS "+JSON.stringify({profile,...stats}));}
