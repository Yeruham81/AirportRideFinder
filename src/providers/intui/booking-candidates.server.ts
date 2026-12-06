import type { NormalizedTransferOffer } from "@/domain/types";
import { findIntuiTravelling } from "./response";
const record=(v:unknown):Record<string,unknown>|null=>v!==null && typeof v==="object" && !Array.isArray(v)?v as Record<string,unknown>:null;
const hosts=new Set(["intui.travel","www.intui.travel","en.intui.travel"]);
// URL must originate in the documented one-way response field, never a
// browser-supplied redirect target. Preserve its opaque path/query; encode literal query spaces only.
type LinkRejection = "missing"|"empty_or_nonstring"|"invalid_url"|"insecure_scheme"|"unexpected_host"|"unsafe_url"|"secret_echo"|"row_mismatch"|"conflicting_fields";
export type BookingLinkDiagnostics = Record<LinkRejection,number>;
export function emptyBookingLinkDiagnostics():BookingLinkDiagnostics {
  return {missing:0,empty_or_nonstring:0,invalid_url:0,insecure_scheme:0,unexpected_host:0,unsafe_url:0,secret_echo:0,row_mismatch:0,conflicting_fields:0};
}
function inspectOrderUrl(raw:unknown): {url:string}|{reason:LinkRejection} {
  if(raw===undefined)return {reason:"missing"};
  if(typeof raw!=="string"||!raw)return {reason:"empty_or_nonstring"};
  if(raw.length>4096 || /[\u0000-\u001f\u007f\\]/.test(raw) || raw.trim()!==raw)return {reason:"unsafe_url"};
  // Official GEO sample includes a vehicle description with a literal space
  // in the query. Encode only those spaces, without reserializing parameters.
  const q=raw.indexOf("?");
  if(raw.includes(" ")&&(q<0||raw.slice(0,q).includes(" ")))return {reason:"unsafe_url"};
  const encoded=raw.replace(/ /g,"%20");
  if(encoded.length>4096)return {reason:"unsafe_url"};
  try {
    const u=new URL(encoded);
    if(u.protocol!=="https:")return {reason:"insecure_scheme"};
    if(!hosts.has(u.hostname))return {reason:"unexpected_host"};
    if(u.username || u.password || u.port || u.hash || u.pathname==="/" || u.pathname.startsWith("/api/") || u.pathname.startsWith("/ajax/"))return {reason:"unsafe_url"};
    return {url:encoded};
  } catch {return {reason:"invalid_url"};}
}
export function validIntuiOrderUrl(raw:unknown):string|null {
  const checked=inspectOrderUrl(raw);return "url" in checked?checked.url:null;
}
export interface IntuiBookingCandidate { offer:NormalizedTransferOffer; orderUrl:string }
// Match the exact original row index assigned by normalizeIntuiOffers.
// Never join by price, vehicle label or potentially repeated product ID.
export function extractIntuiBookingCandidates(body:unknown,offers:readonly NormalizedTransferOffer[],apiKey:string,diagnostics?:BookingLinkDiagnostics):IntuiBookingCandidate[] {
  const reject=(reason:LinkRejection):[]=>{if(diagnostics)diagnostics[reason]++;return [];};
  const rows=findIntuiTravelling(body);
  if(!rows){if(diagnostics)diagnostics.row_mismatch+=offers.length;return [];}
  return offers.flatMap(offer=>{
    if(offer.providerId!=="intui" || offer.source!=="live" || offer.actionable || offer.bookingRef!=="disabled")return reject("row_mismatch");
    const prefix="intui:"+offer.searchRef+":";
    if(!offer.id.startsWith(prefix))return reject("row_mismatch");
    const suffix=offer.id.slice(prefix.length);
    if(!/^(0|[1-9]\d{0,8})$/.test(suffix))return reject("row_mismatch");
    const info=record(record(rows[Number(suffix)])?.["info"]);
    if(!info || String(info["productid"])!==offer.providerOfferId)return reject("row_mismatch");
    // The field table says intuiUrlOrderSingle; the official AR/IG/GEO
    // response examples use IntuiUrlOrderSingle. Accept only these exact
    // aliases on the matched info row, never search arbitrary nested URLs.
    const upper=info["IntuiUrlOrderSingle"],lower=info["intuiUrlOrderSingle"];
    if(upper!==undefined&&lower!==undefined&&upper!==lower)return reject("conflicting_fields");
    const checked=inspectOrderUrl(upper!==undefined?upper:lower);
    if(!("url" in checked))return reject(checked.reason);
    const orderUrl=checked.url;
    if(apiKey && (orderUrl.includes(apiKey)||orderUrl.includes(encodeURIComponent(apiKey))))return reject("secret_echo");
    return [{offer,orderUrl}];
  });
}
