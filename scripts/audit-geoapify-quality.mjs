// Fixed, public test locations only. No production changes or provider traffic.
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
const key=process.env.GEOAPIFY_API_KEY?.trim();
const fixtures=JSON.parse(await readFile(new URL("./geoapify-quality-fixtures.json",import.meta.url),"utf8"));
const dir="geoapify-quality";
await mkdir(dir,{recursive:true});
if(!key){
  console.log("GEOAPIFY_AUDIT_NOT_RUN: configure repository Actions secret GEOAPIFY_API_KEY");
  await writeFile(dir+"/status.json",JSON.stringify({status:"missing_key",tested:0,total:fixtures.length},null,2));
  process.exit(1);
}
const normalize=v=>String(v??"").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const safe=v=>typeof v==="string"&&!v.includes(key)?v.slice(0,400):null;
function tz(v){if(typeof v!=="string")return false;try{new Intl.DateTimeFormat("en",{timeZone:v});return true;}catch{return false;}}
function distance(a,b,c,d){const rad=Math.PI/180;const h=Math.sin((c-a)*rad/2)**2+Math.cos(a*rad)*Math.cos(c*rad)*Math.sin((d-b)*rad/2)**2;return 6371*2*Math.asin(Math.sqrt(Math.min(1,h)));}
function candidate(r,f){
  const valid=typeof r.lat==="number"&&typeof r.lon==="number"&&Math.abs(r.lat)<=90&&Math.abs(r.lon)<=180;
  const km=valid?distance(f.lat,f.lon,r.lat,r.lon):null;
  const name=normalize(r.name),street=normalize(r.street);
  const target=f.kind==="address"?street:name;
  const tokens=f.tokens.every(t=>t.split("|").some(a=>target.includes(normalize(a))));
  const type=String(r.result_type??"");
  // Broad types cannot count as a specific point even when the city is correct.
  const broad=["country","state","county","city","postcode","district","suburb","street"].includes(type);
  const typeOK=f.kind==="city"?type==="city":f.kind==="address"?normalize(r.housenumber)===normalize(f.house)&&!broad:!broad;
  const match=valid&&km<=f.radiusKm&&r.country_code===f.country&&tokens&&typeOK;
  return {name:safe(r.name),formatted:safe(r.formatted),type:safe(type),country:safe(r.country_code),street:safe(r.street),house:safe(r.housenumber),lat:valid?r.lat:null,lon:valid?r.lon:null,distanceKm:km===null?null:Math.round(km*100)/100,timezone:safe(r.timezone?.name),timezoneValid:tz(r.timezone?.name),placeIdPresent:typeof r.place_id==="string"&&r.place_id.length>0&&!r.place_id.includes(key),screenMatch:match};
}
let stop=false,errors=0,calls=0;
async function query(f,mode,text){
  if(stop)return {status:"not_run",candidates:[]};
  await sleep(350);
  const url=new URL("https://api.geoapify.com/v1/geocode/"+(mode==="forward"?"search":"autocomplete"));
  url.searchParams.set("text",text);url.searchParams.set("format","json");url.searchParams.set("lang","en");url.searchParams.set("limit","5");url.searchParams.set("apiKey",key);
  // No country filters or proximity bias: this measures global default search.
  const start=performance.now();calls++;
  try{
    const r=await fetch(url,{redirect:"manual",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json"}});
    if(!r.ok){await r.body?.cancel();if([401,403,429].includes(r.status)||++errors>=3)stop=true;return {status:"http_"+r.status,ms:Math.round(performance.now()-start),candidates:[]};}
    const body=await r.json();
    if(!Array.isArray(body.results)){if(++errors>=3)stop=true;return {status:"invalid_shape",candidates:[]};}
    errors=0;
    return {status:"ok",ms:Math.round(performance.now()-start),candidates:body.results.slice(0,5).map(r=>candidate(r,f))};
  }catch{if(++errors>=3)stop=true;return {status:"network_or_timeout",candidates:[]};}
}
function summarize(r){
  const index=r.candidates.findIndex(x=>x.screenMatch);
  const matched=index<0?null:r.candidates[index];
  return {status:r.status,ms:r.ms??null,rank:index<0?null:index+1,usable:!!matched?.timezoneValid&&!!matched?.placeIdPresent};
}
const rows=[];
for(const f of fixtures){
  const autocomplete=await query(f,"autocomplete",f.query);
  // Forward search is a separate fallback test; not part of autocomplete success.
  const forward=autocomplete.status==="ok"&&!autocomplete.candidates.some(x=>x.screenMatch)?await query(f,"forward",f.query):null;
  const prefix=f.prefix?await query(f,"autocomplete",f.prefix):null;
  const row={id:f.id,kind:f.kind,query:f.query,autocomplete,forward,prefix};rows.push(row);
  console.log("GEOAPIFY_CASE "+JSON.stringify({id:f.id,kind:f.kind,autocomplete:summarize(autocomplete),forward:forward?summarize(forward):null,prefix:prefix?summarize(prefix):null}));
}
const summary={calls,expected:fixtures.length,completed:rows.filter(r=>r.autocomplete.status==="ok").length,byKind:{}};
for(const kind of new Set(fixtures.map(f=>f.kind))){
  const group=rows.filter(r=>r.kind===kind),ok=group.filter(r=>r.autocomplete.status==="ok"),matches=ok.map(r=>summarize(r.autocomplete));
  summary.byKind[kind]={total:group.length,completed:ok.length,top1:matches.filter(x=>x.rank===1).length,top5:matches.filter(x=>x.rank!==null).length,usableTop5:matches.filter(x=>x.usable).length,forwardRescues:group.filter(r=>r.forward&&summarize(r.forward).usable).length,prefixTotal:group.filter(r=>r.prefix).length,prefixTop5:group.filter(r=>r.prefix&&summarize(r.prefix).rank!==null).length};
}
console.log("GEOAPIFY_SUMMARY "+JSON.stringify(summary));
await writeFile(dir+"/results.json",JSON.stringify({summary,fixtures,rows},null,2));
if(summary.completed!==fixtures.length)process.exitCode=1;
