import type { ResolvedGlobalRecord } from "@/search/global-record.server";
import type { GlobalQuoteInput } from "@/providers/gettransfer/global-query";
import { buildGlobalGetTransferQuery } from "@/providers/gettransfer/global-query";
import type { IntuiGeoRequest } from "./request";

// Conservative initial scope: adult-only, ordinary luggage, EUR/USD,
// exact five-minute times. No silent rounding or unsupported extras.
export function buildGlobalIntuiQuery(input:GlobalQuoteInput,from:ResolvedGlobalRecord,to:ResolvedGlobalRecord,airportZone:string|null,now=new Date()):IntuiGeoRequest|null {
  if (input.children || input.infants || input.childSeats || input.boosters || input.skiBags ||
      !["EUR","USD"].includes(input.currency) || Number(input.time.slice(3)) % 5 !== 0) return null;
  // Reuse independent coordinate/time/DST validation, including conservative
  // six-hour lead time during the initial trial (not an Intui contract claim).
  const route=buildGlobalGetTransferQuery(input,from,to,airportZone,now);
  if (!route) return null;
  return {coordinatesType:"GEO",gpsLatR:route.from.lat,gpsLngR:route.from.lng,
    gpsLatEnd:route.to.lat,gpsLngEnd:route.to.lng,adults:input.adults,
    arrivalDateTime:input.date+"T"+input.time+":00",currency:input.currency as "EUR"|"USD",lang:"en",multiprice:false};
}
