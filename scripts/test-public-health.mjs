import test from "node:test";
import assert from "node:assert/strict";
import { runHealth, BASE } from "./public-health.mjs";

const home='<html><head><meta name="robots" content="index, follow"><link rel="canonical" href="'+BASE+'/"><script type="application/ld+json">{}</script></head><body><h1>Compare Airport Transfer Prices Worldwide</h1><a href="mailto:contact@airportridefinder.com">Contact us</a></body></html>';
const robots="User-agent: *\nAllow: /\n"+["/search","/intui-preview","/gettransfer-preview","/gettransfer-production-preview","/transferise-preview","/transferise-production-preview","/alps-preview","/_serverFn"].map(path=>"Disallow: "+path).join("\n")+"\nSitemap: "+BASE+"/sitemap.xml\n";
function response(url){
  const html={"content-type":"text/html"};
  if(url===BASE+"/")return new Response(home,{headers:html});
  if(url===BASE+"/search")return new Response("Find your airport transfer",{headers:{...html,"x-robots-tag":"noindex, nofollow"}});
  if(url===BASE+"/robots.txt")return new Response(robots);
  if(url===BASE+"/sitemap.xml")return new Response("<urlset><url><loc>"+BASE+"/</loc></url></urlset>",{headers:{"content-type":"application/xml"}});
  if(url==="https://airportridefinder.com/")return new Response(null,{status:308,headers:{location:BASE+"/"}});
  throw new Error("Unexpected URL "+url);
}
test("healthy monitor requests only five public URLs, no search parameters",async()=>{
  const calls=[];
  const results=await runHealth({fetchImpl:async(url,opts)=>{calls.push(url);assert.equal(opts.redirect,"manual");assert.equal(new URL(url).search,"");return response(url)},retryDelay:async()=>assert.fail("no retry")});
  assert.equal(new Set(calls).size,5);
  assert.equal(calls.length,5);
  assert.ok(results.every(r=>!r.failed.length && r.attempts===1));
});
test("transient error retries only failed check",async()=>{
  let count=0, delay=0;
  const results=await runHealth({fetchImpl:async(url)=>url===BASE+"/" && ++count===1?new Response("",{status:503}):response(url),retryDelay:async()=>{delay++}});
  assert.equal(count,2);assert.equal(delay,1);
  assert.ok(results.every(r=>!r.failed.length));
  assert.equal(results[0].attempts,2);
});
test("persistent index regression and failed request are detected",async()=>{
  const results=await runHealth({fetchImpl:async(url)=>{
    if(url===BASE+"/robots.txt")return new Response("User-agent: *\nDisallow: /\n");
    if(url===BASE+"/search")throw new Error("private details");
    return response(url);
  },retryDelay:async()=>{}});
  assert.ok(results.find(r=>r.name==="robots").failed.includes("root crawl allowed"));
  assert.deepEqual(results.find(r=>r.name==="search page (no route)").failed,["network or response error"]);
  assert.ok(!JSON.stringify(results).includes("private details"));
  assert.equal(results.filter(r=>r.failed.length).length,2);
});

test("apex redirect must not carry noindex",async()=>{
  const results=await runHealth({fetchImpl:async(url)=>url==="https://airportridefinder.com/"?new Response(null,{status:308,headers:{location:BASE+"/","x-robots-tag":"noindex, nofollow"}}):response(url),retryDelay:async()=>{}});
  assert.deepEqual(results.find(r=>r.name==="apex redirect").failed,["no blocking robots header on homepage redirect"]);
});
