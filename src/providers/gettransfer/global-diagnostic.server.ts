import { resolveGlobalRecord, searchGeoapify, type GlobalSelectionIdentity } from "@/search/global-record.server";
import { buildGlobalGetTransferQuery, globalGetTransferPrices, matchAirportTimeZone, type GlobalQuoteInput } from "./global-query";
import { productionRouteInfo } from "./production-client.server";

// Private diagnostic service only. No registration as a public comparison adapter.
// Its caller must authenticate and reserve the durable diagnostic budget first.
export async function getGlobalGetTransferDiagnostic(
  input: GlobalQuoteInput & { from: GlobalSelectionIdentity; to: GlobalSelectionIdentity },
) {
  const [from,to] = await Promise.all([resolveGlobalRecord(input.from),resolveGlobalRecord(input.to)]);
  if (from.kind === "error" || to.kind === "error") return {kind:"invalid_selection" as const};
  let airportZone: string | null = null;
  if (from.kind === "airport") {
    const answer = await searchGeoapify({query:from.place.name,mode:"forward",countryBias:from.place.countryCode});
    if (answer.kind === "ok") airportZone = matchAirportTimeZone(from.place,answer.places);
  }
  const query = buildGlobalGetTransferQuery(input,from,to,airportZone);
  if (!query) return {kind:"unsupported" as const};
  const result = await productionRouteInfo(query,{token:process.env["GETTRANSFER_PRODUCTION_TOKEN"],timeoutMs:12000});
  if (result.status !== "ok") return {kind:"error" as const,code:result.status};
  const prices = globalGetTransferPrices(result.diagnostics,input.currency);
  return {kind:"ok" as const, prices, retrievedAt:new Date().toISOString(), actionable:false as const};
}
