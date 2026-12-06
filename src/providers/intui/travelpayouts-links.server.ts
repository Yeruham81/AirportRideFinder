import { validIntuiOrderUrl } from "./booking-candidates.server";
export const INTUI_TP_PROJECT=612294;
export const INTUI_TP_SUB_ID="arf_search";
const endpoint="https://api.travelpayouts.com/links/v1/create";
const record=(v:unknown):Record<string,unknown>|null=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:null;
export function validIntuiPartnerUrl(raw:unknown):string|null {
  if(typeof raw!=="string" || raw.length>8192 || /[\u0000-\u0020\u007f\\]/.test(raw))return null;
  try {
    const u=new URL(raw);
    return u.protocol==="https:" && ["intui.tpk.lv","intui.tp.st","intui.tpo.li","intui.tp.media"].includes(u.hostname) &&
      !u.username && !u.password && !u.port && !u.hash && u.pathname!=="/" ? raw:null;
  }catch{return null;}
}
export async function createIntuiPartnerLinks(urls:readonly string[],options:{
  token:string|undefined;marker:string|undefined;fetchImpl?:typeof fetch;
}):Promise<Map<string,string>> {
  const empty=new Map<string,string>();
  const marker=Number(options.marker);
  const token=options.token?.trim();
  if(!token || !options.marker || !/^[1-9]\d{0,11}$/.test(options.marker) || !Number.isSafeInteger(marker) ||
      urls.length<1 || urls.length>10 || urls.some(u=>!validIntuiOrderUrl(u)) ||
      new Set(urls).size!==urls.length)return empty;
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),8000);
  try {
    const r=await (options.fetchImpl??fetch)(endpoint,{method:"POST",redirect:"manual",signal:controller.signal,
      headers:{"X-Access-Token":token,"Content-Type":"application/json",Accept:"application/json"},
      body:JSON.stringify({trs:INTUI_TP_PROJECT,marker,shorten:true,links:urls.map(url=>({url,sub_id:INTUI_TP_SUB_ID}))})});
    if(!r.ok || !r.body || Number(r.headers.get("content-length"))>128000)return empty;
    const reader=r.body.getReader();const decoder=new TextDecoder();let raw="",bytes=0;
    try {
      while(true){const p=await reader.read();if(p.done)break;bytes+=p.value.byteLength;
        if(bytes>128000){void reader.cancel().catch(()=>{});return empty;}
        raw+=decoder.decode(p.value,{stream:true});}
      raw+=decoder.decode();
    }finally{reader.releaseLock();}
    if(raw.includes(token))return empty;
    const body=record(JSON.parse(raw));const result=record(body?.["result"]);
    if(body?.["code"]!=="success" || result?.["trs"]!==INTUI_TP_PROJECT || result?.["marker"]!==marker ||
        !Array.isArray(result?.["links"]) || result["links"].length>10)return empty;
    const seen=new Set<string>();const mapped=new Map<string,string>();
    for(const item of result["links"]){
      const link=record(item);const original=link?.["url"];
      if(typeof original!=="string" || !urls.includes(original))continue;
      if(seen.has(original)){mapped.delete(original);continue;}
      seen.add(original);
      const partner=validIntuiPartnerUrl(link?.["partner_url"]);
      if(link?.["code"]==="success"&&partner&&!partner.includes(token)&&!partner.includes(encodeURIComponent(token)))mapped.set(original,partner);
    }
    return mapped;
  }catch{return empty;}finally{clearTimeout(timer);}
}
