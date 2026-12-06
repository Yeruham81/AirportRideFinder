import type { NormalizedTransferOffer } from "@/domain/types";
import { findIntuiTravelling } from "./response";
const record=(v:unknown):Record<string,unknown>|null=>v!==null && typeof v==="object" && !Array.isArray(v)?v as Record<string,unknown>:null;
const hosts=new Set(["intui.travel","www.intui.travel","en.intui.travel"]);
// URL must originate in the documented one-way response field, never a
// browser-supplied redirect target. Do not rewrite its opaque path/query.
export function validIntuiOrderUrl(raw:unknown):string|null {
  if(typeof raw!=="string" || raw.length>4096 || /[\u0000-\u0020\u007f\\]/.test(raw))return null;
  try {
    const u=new URL(raw);
    if(u.protocol!=="https:" || !hosts.has(u.hostname) || u.username || u.password || u.port || u.hash ||
        u.pathname==="/" || u.pathname.startsWith("/api/") || u.pathname.startsWith("/ajax/"))return null;
    return raw;
  } catch {return null;}
}
export interface IntuiBookingCandidate { offer:NormalizedTransferOffer; orderUrl:string }
// Match the exact original row index assigned by normalizeIntuiOffers.
// Never join by price, vehicle label or potentially repeated product ID.
export function extractIntuiBookingCandidates(body:unknown,offers:readonly NormalizedTransferOffer[],apiKey:string):IntuiBookingCandidate[] {
  const rows=findIntuiTravelling(body);
  if(!rows)return [];
  return offers.flatMap(offer=>{
    if(offer.providerId!=="intui" || offer.source!=="live" || offer.actionable || offer.bookingRef!=="disabled")return [];
    const prefix="intui:"+offer.searchRef+":";
    if(!offer.id.startsWith(prefix))return [];
    const suffix=offer.id.slice(prefix.length);
    if(!/^(0|[1-9]\d{0,8})$/.test(suffix))return [];
    const info=record(record(rows[Number(suffix)])?.["info"]);
    if(!info || String(info["productid"])!==offer.providerOfferId)return [];
    const orderUrl=validIntuiOrderUrl(info["intuiUrlOrderSingle"]);
    if(!orderUrl || (apiKey && (orderUrl.includes(apiKey)||orderUrl.includes(encodeURIComponent(apiKey)))))return [];
    return [{offer,orderUrl}];
  });
}
