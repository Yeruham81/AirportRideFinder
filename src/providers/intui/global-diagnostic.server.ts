import { lookupManagedCoordinateTimeZone } from "@/providers/geoapify/client.server";
import { resolveGlobalRecord, type GlobalSelectionIdentity } from "@/search/global-record.server";
import { validateGlobalRoute, type GlobalQuoteInput } from "@/providers/gettransfer/global-query";
import { buildGlobalIntuiQuery } from "./global-query";
import { fetchIntuiGetAvailCar } from "./client.server";
import { emptyBookingLinkDiagnostics, type IntuiBookingCandidate } from "./booking-candidates.server";
import { createIntuiPartnerLinks } from "./travelpayouts-links.server";

// Call only from an authenticated, rate-limited diagnostic. No public adapter
// or raw order URL is returned. Conversion is separately opted in.
export async function getGlobalIntuiDiagnostic(input:GlobalQuoteInput&{from:GlobalSelectionIdentity;to:GlobalSelectionIdentity;requestMode?:"GEO"|"IG"|undefined}){
  const [from,to]=await Promise.all([resolveGlobalRecord(input.from),resolveGlobalRecord(input.to)]);
  if(from.kind==="error"||to.kind==="error")return {kind:"invalid_selection" as const};
  if(input.requestMode==="IG"&&from.kind!=="airport")return {kind:"error" as const,code:"ig_requires_catalog_airport"};
  let airportZone:string|null=null;
  if(from.kind==="airport"){
    const answer=await lookupManagedCoordinateTimeZone(from.place.coords);
    if(answer.kind!=="ok")return answer;
    airportZone=answer.zone;
  }
  const checked=validateGlobalRoute(input,from,to,airportZone);
  if(checked.kind!=="ok")return checked;
  const query=buildGlobalIntuiQuery(input,from,to,airportZone);
  if(!query)return {kind:"error" as const,code:"intui_party_currency_or_time_unsupported"};
  let candidates:IntuiBookingCandidate[]=[];
  let linkDiagnostics=emptyBookingLinkDiagnostics();
  const requestedAt=Date.now();
  const result=await fetchIntuiGetAvailCar(query,{
    includeResponseShape:true,
    requestMode:input.requestMode??"GEO",
    ...(from.kind==="airport"?{expectedAirportIata:from.place.iata}:{}),
    timeoutMs:12000,normalization:{searchRef:crypto.randomUUID(),retrievedAt:new Date(requestedAt).toISOString(),passengers:input.adults,luggage:input.luggage},
    onBookingCandidates:(rows,diagnostics)=>{candidates=rows;linkDiagnostics=diagnostics;},
  });
  if(result.status==="no_offers")return {kind:"no_offers" as const};
  if(result.status!=="ok")return {kind:"error" as const,code:result.status==="malformed_response"?(result.reason??result.status):result.status,...(result.status==="malformed_response"&&result.responseShape?{responseShape:result.responseShape}:{})};
  // Diagnostic only: at most 10 distinct order URLs; select cheapest verified
  // rows with links, and never convert a raw user-supplied destination URL.
  const ordered=[...candidates].sort((a,b)=>a.offer.price.quotedPrice.minor-b.offer.price.quotedPrice.minor);
  const urls=[...new Set(ordered.map(c=>c.orderUrl))].slice(0,10);
  const linked=process.env["ARF_INTUI_TP_LINK_DIAGNOSTIC_ENABLED"]==="true"
    ?await createIntuiPartnerLinks(urls,{token:process.env["TRAVELPAYOUTS_API_TOKEN"],marker:process.env["TRAVELPAYOUTS_MARKER"]})
    :new Map<string,string>();
  return {kind:"ok" as const,offers:result.offers.map(o=>({
    category:o.category,label:o.providerVehicleLabel,price:o.price.quotedPrice,
    maxPassengers:o.maxPassengers,maxLuggage:o.maxLuggage,cancellation:o.cancellation,
    fees:o.price.taxesAndFees,actionable:false as const,
  })),candidateCount:candidates.length,convertedCount:linked.size,linkDiagnostics,
  ...(result.airportGroupSelection?{airportGroupSelection:result.airportGroupSelection}:{}),
  // The documented 24h is URL lifetime, not a confirmed price guarantee.
  // Do not expose raw order links or treat link conversion as attribution proof.
  linkChecks:ordered.filter(c=>linked.has(c.orderUrl)).slice(0,10).map(c=>({
    category:c.offer.category,price:c.offer.price.quotedPrice,
    partnerUrl:linked.get(c.orderUrl)!,linkExpiresAt:requestedAt+24*3600000,
  }))};
}
