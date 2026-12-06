// Read-only delivery audit of the public production landing and its own assets.
// Raw wire bytes (not fetch's automatically decompressed body).
import https from "node:https";
import { gunzipSync, brotliDecompressSync } from "node:zlib";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const base="https://www.airportridefinder.com";
const maxBytes=2*1024*1024;
function request(url,encoding){
  return new Promise((resolve,reject)=>{
    const req=https.get(url,{family:4,headers:{"Accept-Encoding":encoding,"User-Agent":"AirportRideFinder-DeliveryAudit/1.0"}},res=>{
      const chunks=[];let bytes=0;
      res.on("data",chunk=>{bytes+=chunk.length;if(bytes>maxBytes)res.destroy(new Error("response too large"));else chunks.push(chunk)});
      res.on("error",reject);
      res.on("end",()=>resolve({status:res.statusCode,headers:res.headers,wire:Buffer.concat(chunks)}));
    });
    req.on("error",reject);req.setTimeout(15000,()=>req.destroy(new Error("request timeout")));
  });
}
function decoded(r){
  const encoding=r.headers["content-encoding"]??"identity";
  if(encoding==="gzip")return gunzipSync(r.wire,{maxOutputLength:maxBytes});
  if(encoding==="br")return brotliDecompressSync(r.wire,{maxOutputLength:maxBytes});
  if(encoding==="identity")return r.wire;
  throw new Error("Unexpected content encoding: "+encoding);
}
function report(label,requested,r){
  const body=decoded(r);
  console.log("DELIVERY "+JSON.stringify({label,requested,status:r.status,encoding:r.headers["content-encoding"]??"identity",wireBytes:r.wire.length,decodedBytes:body.length,cacheControl:r.headers["cache-control"]??null,cdnCache:r.headers["x-hcdn-cache-status"]??null,age:r.headers.age??null,vary:r.headers.vary??null,etag:r.headers.etag??null,contentType:r.headers["content-type"]??null,robots:r.headers["x-robots-tag"]??null}));
  return body;
}
const home=await request(base+"/","identity");
assert.equal(home.status,200);const html=report("home","identity",home).toString("utf8");
assert.match(html,/Compare Airport Transfer Prices Worldwide/);
assert.doesNotMatch(home.headers["x-robots-tag"]??"",/\bnoindex\b/i);
const apex=await request("https://airportridefinder.com/","identity");
report("apex","identity",apex);
assert.ok([301,308].includes(apex.status));assert.equal(apex.headers.location,base+"/");
assert.doesNotMatch(apex.headers["x-robots-tag"]??"",/\bnoindex\b/i);
const paths=[...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"?#]+)"/g)].map(m=>m[1]))];
const assets=[["main-js",paths.find(p=>/\/index-[^/]+\.js$/.test(p))],["css",paths.find(p=>/\/styles-[^/]+\.css$/.test(p))],["hero",paths.find(p=>/\/hero-airport-[^/]+\.jpg$/.test(p))]];
assert.ok(assets.every(([,p])=>p),"expected three assets in SSR");
for(const [label,path] of [["home","/"],...assets]){
  const hash=buf=>createHash("sha256").update(buf).digest("hex");
  let identityHash=null;
  for(const encoding of ["identity","br","gzip","br, gzip","br, gzip"]){
    const r=await request(base+path,encoding);
    assert.equal(r.status,200,label);
    const body=report(label,encoding,r);
    // Dynamic SSR can legitimately vary between requests.
    if(label!=="home"){
      if(identityHash===null)identityHash=hash(body);
      else assert.equal(hash(body),identityHash,label+" decoded bytes differ across encodings");
    }
  }
}
console.log("PASS delivery measurements (no supplier or analytics requests)");
