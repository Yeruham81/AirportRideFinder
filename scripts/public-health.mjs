// Public HTTP observations only: no quote RPCs, provider requests or analytics.
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export const BASE = "https://www.airportridefinder.com";
const BLOCKED = ["/search", "/intui-preview", "/gettransfer-preview", "/gettransfer-production-preview", "/transferise-preview", "/transferise-production-preview", "/alps-preview", "/_serverFn"];
const NOINDEX = /\b(?:noindex|none)\b/i;
const checks = [
  { name: "homepage", url: BASE + "/", validate: (r, body) => [
    [r.status === 200, "HTTP 200"],
    [/text\/html/i.test(r.headers.get("content-type") ?? ""), "HTML response"],
    [/<h1[^>]*>[^<]*Compare Airport Transfer Prices Worldwide/i.test(body), "homepage heading"],
    [!body.includes("Live search is being prepared"), "public search enabled"],
    [/<meta\b[^>]*name="robots"[^>]*content="index,\s*follow"/i.test(body) || /<meta\b[^>]*content="index,\s*follow"[^>]*name="robots"/i.test(body), "indexable robots meta"],
    [!NOINDEX.test(r.headers.get("x-robots-tag") ?? ""), "no blocking robots header"],
    [/<link\b[^>]*rel="canonical"[^>]*href="https:\/\/www\.airportridefinder\.com\/"/i.test(body) || /<link\b[^>]*href="https:\/\/www\.airportridefinder\.com\/"[^>]*rel="canonical"/i.test(body), "canonical URL"],
    [/type="application\/ld\+json"/i.test(body), "structured data present"],
    [/href="mailto:contact@airportridefinder\.com"/i.test(body), "public contact link"],
  ] },
  { name: "search page (no route)", url: BASE + "/search", validate: (r, body) => [
    [r.status === 200, "HTTP 200"],
    [/text\/html/i.test(r.headers.get("content-type") ?? ""), "HTML response"],
    [NOINDEX.test(r.headers.get("x-robots-tag") ?? ""), "noindex header"],
    [/Find your airport transfer/i.test(body), "search page content"],
  ] },
  { name: "robots", url: BASE + "/robots.txt", validate: (r, body) => [
    [r.status === 200, "HTTP 200"],
    [/^Allow:\s*\/\s*$/im.test(body) && !/^Disallow:\s*\/\s*$/im.test(body), "root crawl allowed"],
    [BLOCKED.every(path=>body.split(/\r?\n/).some(line=>line.trim()==="Disallow: "+path)), "search, previews and RPC excluded"],
    [body.split(/\r?\n/).some(line=>line.trim()==="Sitemap: "+BASE+"/sitemap.xml"), "sitemap reference"],
  ] },
  { name: "sitemap", url: BASE + "/sitemap.xml", validate: (r, body) => [
    [r.status === 200 && /xml/i.test(r.headers.get("content-type") ?? ""), "XML HTTP 200"],
    [JSON.stringify([...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]))===JSON.stringify([BASE+"/"]), "canonical homepage only"],
  ] },
  { name: "apex redirect", url: "https://airportridefinder.com/", validate: (r) => [
    [[301,308].includes(r.status) && r.headers.get("location")===BASE+"/", "permanent canonical redirect"],
    [!NOINDEX.test(r.headers.get("x-robots-tag") ?? ""), "no blocking robots header on homepage redirect"],
  ] },
];

export async function probe(check, fetchImpl=fetch) {
  const start=Date.now();
  try {
    const response=await fetchImpl(check.url,{redirect:"manual",signal:AbortSignal.timeout(12000),headers:{"User-Agent":"AirportRideFinder-Health/1.0"}});
    const body=await response.text();
    const failed=check.validate(response,body).filter(([ok])=>!ok).map(([,label])=>label);
    return {name:check.name,status:response.status,ms:Date.now()-start,failed};
  }catch{
    // Never emit response bodies, headers, URLs with parameters or exception text.
    return {name:check.name,status:null,ms:Date.now()-start,failed:["network or response error"]};
  }
}

export async function runHealth({fetchImpl=fetch, retryDelay=()=>sleep(20000)}={}) {
  const first=await Promise.all(checks.map(check=>probe(check,fetchImpl)));
  if(first.every(r=>r.failed.length===0))return first.map(r=>({...r,attempts:1}));
  await retryDelay();
  return Promise.all(first.map(async (r,i)=>{
    if(!r.failed.length)return {...r,attempts:1};
    const second=await probe(checks[i],fetchImpl);
    return {...second,attempts:2,initialFailure:r.failed};
  }));
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const results=await runHealth();
  for(const result of results) console.log(JSON.stringify(result));
  if(results.some(r=>r.failed.length))process.exitCode=1;
}
