// Exercise the actual compiled TanStack HTTP RPC transport on a local managed
// server. No supplier network calls, no real secrets, no test endpoints.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { createHmac } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import ts from "typescript";
import { toJSONAsync, fromCrossJSON } from "seroval";
import { fakeManagedSecrets as secrets } from "./managed-test-canaries.mjs";

const date=new Date(Date.now()+21*86400000).toISOString().slice(0,10);
const simple={date,time:"14:00",passengers:2};
const route={...simple,routeId:"london"};
const trip={...simple,from:{id:"airport:1",query:"Antalya"},to:{id:"hotel:811",query:"Rixos"},
  currency:"EUR",pickupTimeZone:"Europe/Istanbul"};
const password={password:secrets.INTUI_PREVIEW_ACCESS_PASSWORD},query={query:"Antalya"};
const off={kind:"disabled"},placesOff={kind:"error",code:"disabled"},unavailable={kind:"error",code:"unavailable"};
const cases=[
  ["getLiveSearchAvailability",undefined,{enabled:false,providers:[]}],
  ["getLiveTransferisePlaces",query,unavailable],
  ["searchLiveTransferise",trip,unavailable],
  ["getAlpsSandboxStatus",undefined,off],["unlockAlpsSandbox",password,off],["searchAlpsSandbox",simple,off],
  ["getGetTransferPreviewStatus",undefined,off],["unlockGetTransferPreview",password,off],["searchGetTransferPreview",route,off],
  ["getGetTransferProductionPreviewStatus",undefined,off],["unlockGetTransferProductionPreview",password,off],["searchGetTransferProductionPreview",route,off],
  ["unlockIntuiPreview",password,off],["loadIntuiPreview",{from:"lhr",to:"central-london",date,time:"14:00",pax:2,bags:2},off],
  ["getTransferisePreviewStatus",undefined,off],["unlockTransferisePreview",password,off],["getTransferisePlaces",query,placesOff],["searchTransferisePreview",trip,off],
  ["getTransferiseProductionPreviewStatus",undefined,off],["unlockTransferiseProductionPreview",password,off],["getTransferiseProductionPlaces",query,placesOff],["searchTransferiseProductionPreview",trip,off],
];
const logoutNames=["lockAlpsSandbox","lockGetTransferPreview","lockGetTransferProductionPreview","lockIntuiPreview","lockTransferisePreview","lockTransferiseProductionPreview"];
for(const name of logoutNames)cases.push([name,undefined,{kind:"signed_out"}]);
const wanted=new Set(cases.map(([name])=>name));
const ids=new Map();
const discovered=new Set();
function propertyName(node){
  return ts.isIdentifier(node)||ts.isStringLiteral(node)?node.text:null;
}
function inspect(source){
  const tree=ts.createSourceFile("compiled.mjs",source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  function visit(node){
    if(ts.isPropertyAssignment(node)&&ts.isObjectLiteralExpression(node.initializer)){
      const id=propertyName(node.name);
      const fn=node.initializer.properties.find(p=>ts.isPropertyAssignment(p)&&propertyName(p.name)==="functionName");
      if(id&&fn&&ts.isStringLiteral(fn.initializer)){
        const exported=fn.initializer.text;
        discovered.add(exported);
        for(const name of wanted){
          if(exported===name||exported.startsWith(name+"_")||exported.startsWith(name+"$")){
            assert.ok(!ids.has(name)||ids.get(name)===id,"ambiguous compiled function ID: "+name);
            ids.set(name,id);
          }
        }
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
}
async function walk(dir){
  for(const entry of await readdir(dir,{withFileTypes:true})){
    const p=join(dir,entry.name);
    if(entry.isDirectory())await walk(p);
    else if(entry.isFile()&&/\.m?js$/.test(p)){
      const source=await readFile(p,"utf8");
      if(source.includes("functionName")&&[...wanted].some(name=>source.includes(name)))inspect(source);
    }
  }
}
await walk("hostinger-dist/server");
const missing=[...wanted].filter(name=>!ids.has(name));
assert.equal(missing.length,0,"compiled manifest missing: "+missing.join(", ")+"; discovered: "+[...discovered].join(", "));
assert.equal(new Set(ids.values()).size,cases.length,"RPC IDs must be distinct");
console.log("PASS compiled RPC manifest: "+ids.size+" expected functions");

const socket=createServer();
socket.listen(0,"127.0.0.1");await once(socket,"listening");
const port=socket.address().port;
await new Promise((resolve,reject)=>socket.close(e=>e?reject(e):resolve()));
const base="http://127.0.0.1:"+port;
const temp=await mkdtemp(join(tmpdir(),"arf-rpc-"));
const log=join(temp,"egress.log");await writeFile(log,"");
const env={...process.env};
for(const key of Object.keys(env))if(/^(PUBLIC_TRANSFER_SEARCH_|TRANSFERISE_|ALPS2ALPS_|GETTRANSFER_|INTUI_|ARF_)/.test(key))delete env[key];
for(const flag of ["PUBLIC_TRANSFER_SEARCH_ENABLED","TRANSFERISE_PUBLIC_ENABLED","ALPS2ALPS_PUBLIC_ENABLED","INTUI_PREVIEW_ENABLED","INTUI_LIVE_ENABLED",
  "GETTRANSFER_SANDBOX_PREVIEW_ENABLED","GETTRANSFER_PRODUCTION_PREVIEW_ENABLED","TRANSFERISE_SANDBOX_PREVIEW_ENABLED",
  "TRANSFERISE_PRODUCTION_PREVIEW_ENABLED","ALPS2ALPS_SANDBOX_PREVIEW_ENABLED"])env[flag]="true";
Object.assign(env,secrets,{NODE_ENV:"production",ARF_MANAGED_NODE:"false",HOST:"127.0.0.1",NITRO_HOST:"127.0.0.1",
  PORT:String(port),NITRO_PORT:String(port),ARF_TEST_LOOPBACK_ORIGIN:base,ARF_TEST_EGRESS_LOG:log});
const child=spawn(process.execPath,["--import","./scripts/managed-test-egress.mjs","hostinger-start.js"],{env,stdio:"inherit"});
let spawnError;child.on("error",e=>{spawnError=e;});
const cookieNames=["__Host-arf-alps-sandbox","__Host-arf-gettransfer-sandbox","__Host-arf-gettransfer-production",
  "__Host-arf-intui-preview","__Host-arf-transferise-sandbox","__Host-arf-transferise-production"];
const payload=Math.floor(Date.now()/1000+1200)+"."+"a".repeat(32);
const token=payload+"."+createHmac("sha256",secrets.INTUI_PREVIEW_SESSION_SECRET).update(payload).digest("hex");
const cookie=cookieNames.map(name=>name+"="+token).join("; ");
function privacy(res,name){
  assert.match(res.headers.get("cache-control")??"",/no-store/i,name);
  assert.match(res.headers.get("x-robots-tag")??"",/noindex, nofollow/i,name);
  assert.equal(res.headers.get("x-content-type-options"),"nosniff",name);
  assert.equal(res.headers.get("x-frame-options"),"DENY",name);
  assert.equal(res.headers.get("permissions-policy"),"camera=(), microphone=(), geolocation=(), payment=(), usb=()",name);
  assert.match(res.headers.get("content-security-policy")??"",/frame-ancestors 'none'/,name);
  assert.match(res.headers.get("content-security-policy")??"",/connect-src 'self' https:\/\/booking\.alps2alps\.com/,name);
}
function noSecrets(body,name){
  for(const [key,value] of Object.entries(secrets))assert.ok(!body.includes(value),"fake secret in response: "+key+" "+name);
  assert.ok(!body.includes(token),"session leaked: "+name);
}
try{
  let ready=false;
  for(let i=0;i<120;i++){
    if(spawnError)throw spawnError;
    assert.equal(child.exitCode,null,"server exited during startup");
    try{const res=await fetch(base+"/",{signal:AbortSignal.timeout(1000)});await res.text();if(res.ok){ready=true;break;}}catch{}
    await sleep(250);
  }
  assert.ok(ready,"managed HTTP server unavailable");
  let largestRpcBody=0;
  for(const [name,data,expected] of cases){
    const id=ids.get(name);
    const serialized=JSON.stringify(await toJSONAsync(data===undefined?{}:{data}));
    largestRpcBody=Math.max(largestRpcBody,Buffer.byteLength(serialized));
    const res=await fetch(base+"/_serverFn/"+encodeURIComponent(id),{method:"POST",redirect:"manual",
      headers:{"content-type":"application/json","accept":"application/json","x-tsr-serverfn":"true",
        "origin":base,"sec-fetch-site":"same-origin","cookie":cookie},body:serialized,signal:AbortSignal.timeout(10000)});
    const body=await res.text();
    noSecrets(body,name);
    assert.equal(res.status,200,name+" actual RPC HTTP status");
    privacy(res,name);
    assert.match(res.headers.get("content-type")??"",/application\/json/i,name);
    const decoded=fromCrossJSON(JSON.parse(body), {});
    assert.deepEqual(decoded.result,expected,name+" actual RPC result");
    assert.equal(decoded.error,undefined,name+" unexpected RPC error");
    if(!logoutNames.includes(name))assert.equal(res.headers.get("set-cookie"),null,name+" must not establish session");
    console.log("PASS HTTP RPC",name);
  }
  // Verify the existing framework CSRF guard over the compiled HTTP transport.
  const foreignOrigin="https://untrusted.example";
  const crossSite=await fetch(base+"/_serverFn/"+encodeURIComponent(ids.get("getLiveSearchAvailability")),{
    method:"POST",redirect:"manual",headers:{"content-type":"application/json","accept":"application/json",
      "x-tsr-serverfn":"true","origin":foreignOrigin,"sec-fetch-site":"cross-site","cookie":cookie},
    body:JSON.stringify(await toJSONAsync({})),signal:AbortSignal.timeout(10000)});
  const deniedBody=await crossSite.text();noSecrets(deniedBody,"cross-site RPC");
  assert.equal(crossSite.status,403,"cross-site RPC must be forbidden");
  assert.equal(crossSite.headers.get("set-cookie"),null,"cross-site must not create a session");
  privacy(crossSite,"cross-site RPC");
  console.log("PASS cross-site RPC rejected");
  // Exercise the actual managed transport, not a mocked Request.
  const maxBody=64*1024;
  assert.ok(largestRpcBody<maxBody,"existing RPC fixtures fit within limit");
  console.log("PASS normal RPC payloads: largest fixture "+largestRpcBody+" bytes");
  const limitUrl=base+"/_serverFn/"+encodeURIComponent(ids.get("getLiveSearchAvailability"));
  const limitHeaders={"content-type":"application/json","accept":"application/json","x-tsr-serverfn":"true",
    "origin":base,"sec-fetch-site":"same-origin","cookie":cookie};
  const valid=JSON.stringify(await toJSONAsync({}));
  const exact=valid+" ".repeat(maxBody-Buffer.byteLength(valid));
  function streamChunks(parts){
    return new ReadableStream({start(controller){
      for(const part of parts)controller.enqueue(new TextEncoder().encode(part));
      controller.close();
    }});
  }
  async function checkLimit(label,body,status,chunked=false){
    const response=await fetch(limitUrl,{method:"POST",redirect:"manual",headers:limitHeaders,body,
      ...(chunked?{duplex:"half"}:{}),signal:AbortSignal.timeout(10000)});
    const content=await response.text();
    privacy(response,label);noSecrets(content,label);
    assert.equal(response.status,status,label);
    assert.equal(response.headers.get("set-cookie"),null,label);
    if(status===413)assert.equal(content,"Request body too large",label);
    else assert.deepEqual(fromCrossJSON(JSON.parse(content),{}).result,{enabled:false,providers:[]},label);
    console.log("PASS RPC body limit",label);
  }
  await checkLimit("exact 64 KiB Content-Length",exact,200);
  await checkLimit("64 KiB + 1 Content-Length",exact+" ",413);
  await checkLimit("exact 64 KiB chunked",streamChunks([exact.slice(0,32768),exact.slice(32768)]),200,true);
  await checkLimit("64 KiB + 1 chunked",streamChunks([exact.slice(0,32768),exact.slice(32768)," "]),413,true);
  await checkLimit("UTF-8 byte length, not character count",streamChunks(["é".repeat(20000),"é".repeat(13000)]),413,true);
  for(const path of ["/.env","/.env.example","/.git/config","/hostinger-runtime.js","/hostinger-dist/server/index.mjs",
    "/scripts/managed-budget-store.mjs","/private-arf/rate-limits.sqlite"]){
    const res=await fetch(base+path,{redirect:"manual",signal:AbortSignal.timeout(5000)});
    const body=await res.text();noSecrets(body,path);
    assert.equal(res.status,404,path+" private file not publicly served");
    console.log("PASS private path",path);
  }
  assert.equal(await readFile(log,"utf8"),"","unexpected upstream fetch attempted");
  console.log("PASS actual managed RPC transport: "+cases.length+" functions, private paths, zero upstream fetch attempts");
}finally{
  if(child.pid&&child.exitCode===null&&child.signalCode===null){
    const exit=once(child,"exit");child.kill("SIGTERM");
    if(!await Promise.race([exit.then(()=>true),sleep(3000).then(()=>false)])){child.kill("SIGKILL");await exit;}
  }
  await rm(temp,{recursive:true,force:true});
}
