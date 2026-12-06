import { createServerFn } from "@tanstack/react-start";
import { getRequest,getRequestHeader,setResponseHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { intuiComparisonEnabled } from "./intui-public-policy.server";
import { getTransferStartingPricesEnabled } from "./gettransfer-public-policy.server";
import { consumeManagedIntuiBudget,consumeManagedGetTransferBudget } from "./managed-budget-bridge.server";
import { fetchGlobalComparison } from "./global-comparison.server";
import type { GlobalComparisonResult } from "./global-comparison.types";
const identity=z.object({
  id:z.string().max(524).regex(/^(?:ourairports\|[1-9]\d{0,15}|geoapify\|[^\u0000-\u001f\u007f]{1,512})$/),
  query:z.string().trim().min(2).max(100),mode:z.enum(["autocomplete","forward"]),
  countryBias:z.string().regex(/^[a-z]{2}$/).optional(),
}).strict();
const count=z.number().int().min(0).max(16);
// Reserved for explicit visitor-committed searches; no route loader calls it.
export const searchGlobalComparison=createServerFn({method:"POST"})
  .validator((input:unknown)=>z.object({
    from:identity,to:identity,date:z.string().max(32),time:z.string().max(32),pickupTimeZone:z.string().max(80),
    adults:count,children:count,infants:count,childSeats:count,boosters:count,luggage:count,skiBags:count,
    currency:z.enum(["EUR","GBP","USD"]),
  }).strict().parse(input))
  .handler(async({data}):Promise<GlobalComparisonResult>=>{
    setResponseHeader("Cache-Control","private, no-store");
    const empty=(status:"disabled"|"error"|"rate_limited")=>({status,offers:[] as []});
    if(getRequestHeader("origin")!=="https://www.airportridefinder.com"||new URL(getRequest().url).hostname!=="www.airportridefinder.com")
      return {intui:empty("error"),gettransfer:empty("error")};
    const i=intuiComparisonEnabled(),g=getTransferStartingPricesEnabled();
    const allowed={intui:i&&consumeManagedIntuiBudget(),gettransfer:g&&consumeManagedGetTransferBudget()};
    if(!allowed.intui&&!allowed.gettransfer)return {intui:empty(i?"rate_limited":"disabled"),gettransfer:empty(g?"rate_limited":"disabled")};
    const result=await fetchGlobalComparison(data,allowed).catch(()=>({intui:empty("error"),gettransfer:empty("error")}));
    return {intui:allowed.intui?result.intui:empty(i?"rate_limited":"disabled"),
      gettransfer:allowed.gettransfer?result.gettransfer:empty(g?"rate_limited":"disabled")};
  });
