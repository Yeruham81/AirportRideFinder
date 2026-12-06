import { resolveGlobalRecord } from "./global-record.server";
import { lookupManagedCoordinateTimeZone } from "@/providers/geoapify/client.server";
import { validateGlobalRoute } from "@/providers/gettransfer/global-query";
import { buildGlobalIntuiQuery } from "@/providers/intui/global-query";
import { fetchIntuiGetAvailCar } from "@/providers/intui/client.server";
import { createIntuiPartnerLinks } from "@/providers/intui/travelpayouts-links.server";
import { chooseIntuiComparisonCandidates,linkedIntuiComparisonOffers } from "@/providers/intui/comparison-offers";
import type { IntuiBookingCandidate } from "@/providers/intui/booking-candidates.server";
import { productionRouteInfo } from "@/providers/gettransfer/production-client.server";
import { startingPrices,type StartingPrice } from "@/providers/gettransfer/starting-prices";
import type { GlobalComparisonInput,GlobalComparisonResult,ComparisonProviderResult,IntuiComparisonOffer } from "./global-comparison.types";

type Denial="disabled"|"unsupported"|"no_offers"|"error"|"timeout"|"rate_limited";
const empty=(status:Denial):{status:Denial;offers:[]}=>({status,offers:[]});
export async function fetchGlobalComparison(input:GlobalComparisonInput,allowed:{intui:boolean;gettransfer:boolean}):Promise<GlobalComparisonResult>{
  const both=(status:Denial):GlobalComparisonResult=>({
    intui:empty(allowed.intui?status:"disabled"),gettransfer:empty(allowed.gettransfer?status:"disabled"),
  });
  if(!allowed.intui&&!allowed.gettransfer)return both("disabled");
  let [from,to]=await Promise.all([resolveGlobalRecord(input.from),resolveGlobalRecord(input.to)]);
  if(from.kind==="error"||to.kind==="error")return both("unsupported");
  let airportZone:string|null=null;
  if(from.kind==="airport"||!from.place.timeZone){
    const zone=await lookupManagedCoordinateTimeZone(from.place.coords);
    if(zone.kind!=="ok")return both("error");
    if(from.kind==="airport")airportZone=zone.zone;
    else from={...from,place:{...from.place,timeZone:zone.zone}};
  }
  const zone=from.kind==="airport"?airportZone:from.place.timeZone;
  if(!zone||zone!==input.pickupTimeZone)return both("unsupported");
  const checked=validateGlobalRoute(input,from,to,airportZone);
  if(checked.kind!=="ok")return both("unsupported");
  async function intui():Promise<ComparisonProviderResult<IntuiComparisonOffer>>{
    if(!allowed.intui)return empty("disabled");
    const query=buildGlobalIntuiQuery(input,from,to,airportZone);
    if(!query)return empty("unsupported");
    let candidates:IntuiBookingCandidate[]=[];
    const quotedAt=Date.now();
    const result=await fetchIntuiGetAvailCar(query,{
      strictComparison:true,requestMode:"GEO",...(from.kind==="airport"?{expectedAirportIata:from.place.iata}:{}),
      timeoutMs:12000,normalization:{searchRef:crypto.randomUUID(),retrievedAt:new Date(quotedAt).toISOString(),passengers:input.adults,luggage:input.luggage},
      onBookingCandidates:rows=>{candidates=rows;},
    });
    if(result.status==="no_offers")return empty("no_offers");
    if(result.status!=="ok")return empty(result.status==="timeout"?"timeout":result.status==="rate_limited"?"rate_limited":"error");
    const chosen=chooseIntuiComparisonCandidates(candidates);
    if(!chosen.length)return empty("no_offers");
    const links=await createIntuiPartnerLinks(chosen.map(c=>c.orderUrl),{token:process.env["TRAVELPAYOUTS_API_TOKEN"],marker:process.env["TRAVELPAYOUTS_MARKER"]});
    const offers=linkedIntuiComparisonOffers(chosen,links,quotedAt,input.luggage);
    return offers.length?{status:"ok",offers}:empty("error");
  }
  const route=checked.query;
  async function gettransfer():Promise<ComparisonProviderResult<StartingPrice>>{
    if(!allowed.gettransfer)return empty("disabled");
    const result=await productionRouteInfo(route,{token:process.env["GETTRANSFER_PRODUCTION_TOKEN"],timeoutMs:12000});
    if(result.status!=="ok")return empty(result.status==="timeout"?"timeout":result.status==="rate_limited"?"rate_limited":"error");
    const offers=startingPrices(result.diagnostics,input.currency);
    return offers.length?{status:"ok",offers}:empty("no_offers");
  }
  // No retry, quote cache, booking creation or raw response exposure.
  const [i,g]=await Promise.all([intui().catch(()=>empty("error")),gettransfer().catch(()=>empty("error"))]);
  return {intui:i,gettransfer:g};
}
