import type { LiveProviderResult, LiveSearchResponse } from "@/domain/live";
import type { GlobalComparisonResult } from "./global-comparison.types";
import { validIntuiPartnerUrl } from "@/providers/intui/partner-url";

export function mergeGlobalComparison(response:LiveSearchResponse,comparison:GlobalComparisonResult|null):LiveSearchResponse{
  if(!comparison)return response;
  const i=comparison.intui;
  const offers=(i.status==="ok"?i.offers:[]).filter(o=>o.price.currency===response.request.currency&&!!validIntuiPartnerUrl(o.bookingUrl)&&
    o.maxPassengers>=response.request.adults+response.request.children+response.request.infants&&o.maxLuggage>=response.request.luggage)
    .map(o=>({...o,bookingScope:"vehicle" as const,bagMode:null}));
  const status:LiveProviderResult["status"]=i.status==="ok"?(offers.length?"ok":"no_offers"):
    i.status==="rate_limited"?"error":i.status==="disabled"?"unsupported":i.status;
  return {...response,results:i.status==="disabled"?response.results:[...response.results,{providerId:"intui",status,offers}],
    ...(comparison.gettransfer.status==="disabled"?{}:{startingPrices:comparison.gettransfer})};
}
