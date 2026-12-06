import { COMPARISON_QUOTE_MAX_AGE_MS } from "@/domain/quote-lifetime";
import type { IntuiBookingCandidate } from "./booking-candidates.server";
import type { IntuiComparisonOffer } from "@/search/global-comparison.types";
// At most ten tracked links per committed search. Preserve category diversity
// before filling remaining slots by price. Never return a raw order URL.
export function chooseIntuiComparisonCandidates(candidates:readonly IntuiBookingCandidate[]):IntuiBookingCandidate[]{
  const ordered=[...candidates].sort((a,b)=>a.offer.price.quotedPrice.minor-b.offer.price.quotedPrice.minor||a.offer.id.localeCompare(b.offer.id));
  const seenUrls=new Set<string>(),seenCategories=new Set<string>();
  const first:IntuiBookingCandidate[]=[],rest:IntuiBookingCandidate[]=[];
  for(const c of ordered){
    if(seenUrls.has(c.orderUrl))continue;
    seenUrls.add(c.orderUrl);
    if(seenCategories.has(c.offer.category))rest.push(c);
    else {seenCategories.add(c.offer.category);first.push(c);}
  }
  return [...first,...rest].slice(0,10);
}
// Conservative display lifetime, not a provider price guarantee.
export const INTUI_COMPARISON_MAX_AGE_MS= COMPARISON_QUOTE_MAX_AGE_MS;
export function linkedIntuiComparisonOffers(candidates:readonly IntuiBookingCandidate[],links:ReadonlyMap<string,string>,quotedAt:number,bags:number):IntuiComparisonOffer[]{
  return candidates.flatMap(({offer,orderUrl})=>{
    const bookingUrl=links.get(orderUrl);
    if(!bookingUrl||offer.maxPassengers===null||offer.maxLuggage===null||offer.maxLuggage<bags)return [];
    return [{id:offer.id,providerId:"intui" as const,vehicleLabel:offer.providerVehicleLabel,
      category:offer.category,price:offer.price.quotedPrice,maxPassengers:offer.maxPassengers,
      maxLuggage:offer.maxLuggage,confirmedBags:bags,quotedAt,expiresAt:quotedAt+INTUI_COMPARISON_MAX_AGE_MS,bookingUrl}];
  });
}
