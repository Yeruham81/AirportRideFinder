import { lookupManagedCoordinateTimeZone } from "@/providers/geoapify/client.server";
import { resolveGlobalRecord, type GlobalSelectionIdentity } from "@/search/global-record.server";
import { validateGlobalRoute, globalGetTransferPrices, type GlobalQuoteInput } from "./global-query";
import { startingPrices } from "./starting-prices";
import { productionRouteInfo } from "./production-client.server";

// Private diagnostic service only. No registration as a public comparison adapter.
// Its caller must authenticate and reserve the durable diagnostic budget first.
async function fetchResolvedRoute(input: GlobalQuoteInput & { from: GlobalSelectionIdentity; to: GlobalSelectionIdentity }) {
  const [from,to] = await Promise.all([resolveGlobalRecord(input.from),resolveGlobalRecord(input.to)]);
  if (from.kind === "error" || to.kind === "error") return {kind:"invalid_selection" as const};
  let airportZone: string | null = null;
  if (from.kind === "airport") {
    const answer=await lookupManagedCoordinateTimeZone(from.place.coords);
    if(answer.kind!=="ok")return answer;
    airportZone=answer.zone;
  }
  const checked=validateGlobalRoute(input,from,to,airportZone);
  if(checked.kind!=="ok")return checked;
  const query=checked.query;
  const result = await productionRouteInfo(query,{token:process.env["GETTRANSFER_PRODUCTION_TOKEN"],timeoutMs:12000});
  if (result.status !== "ok") return {kind:"error" as const,code:result.status};
  return {kind:"ok" as const, diagnostics:result.diagnostics};
}

type Input = GlobalQuoteInput & {from: GlobalSelectionIdentity; to: GlobalSelectionIdentity};
export async function getGlobalGetTransferDiagnostic(input: Input) {
  const result = await fetchResolvedRoute(input);
  if (result.kind !== "ok") return result;
  return {kind:"ok" as const,prices:globalGetTransferPrices(result.diagnostics,input.currency),retrievedAt:new Date().toISOString(),actionable:false as const};
}
export async function getGlobalGetTransferStartingPrices(input: Input) {
  const result = await fetchResolvedRoute(input);
  if (result.kind !== "ok") return {kind:"error" as const,code:result.kind==="error"?result.code:result.kind};
  return {kind:"ok" as const,prices:startingPrices(result.diagnostics,input.currency)};
}
