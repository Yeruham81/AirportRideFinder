import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { LiveLocation, LiveSearchRequest } from "@/domain/live";
import { formatMoney } from "@/domain/money";
import { PARTNER_LINKS } from "@/providers/affiliate-links";
import { searchGetTransferStartingPrices, type StartingPriceResult } from "@/search/gettransfer-starting.functions";
import { trackTransferEvent } from "@/lib/analytics";

function identity(p:LiveLocation) {
  if (!p.global) return null;
  return {id:p.id,query:p.searchQuery,mode:p.global.mode ?? "autocomplete" as const,
    ...(p.global.countryBias ? {countryBias:p.global.countryBias} : {})};
}
// Explicit visitor action only. This separate panel is keyed by committed
// route in SearchPage; no provider data is retained across searches.
export function GetTransferStartingPrices({request}:{request:LiveSearchRequest}) {
  const [state,setState] = useState<StartingPriceResult | null>(null);
  const [busy,setBusy] = useState(false);
  const from=identity(request.from),to=identity(request.to);
  if (!from || !to || request.childSeats || request.boosters || request.skiBags) return null;
  async function load() {
    if (busy || !from || !to) return;
    setState(null);
    setBusy(true);
    try {
      setState(await searchGetTransferStartingPrices({data:{
        from,to,date:request.date,time:request.time,adults:request.adults,
        children:request.children,infants:request.infants,childSeats:request.childSeats,
        boosters:request.boosters,luggage:request.luggage,skiBags:request.skiBags,currency:request.currency,
      }}));
    } catch { setState({kind:"error",code:"unavailable"}); }
    finally { setBusy(false); }
  }
  return <section aria-label="GetTransfer starting prices" className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-lg font-bold">GetTransfer starting prices</h2>
      <button type="button" disabled={busy} onClick={()=>void load()} className="rounded-lg border px-3 py-2 text-sm font-semibold text-primary disabled:opacity-50">
        {busy ? "Checking prices…" : state ? "Refresh starting prices" : "Check starting prices"}
      </button>
    </div>
    <p className="text-sm text-muted-foreground">Starting prices only. Enter your trip details on GetTransfer to confirm the final price and luggage capacity.</p>
    {state?.kind==="error" && <p role="status" className="text-sm text-muted-foreground">Starting prices are unavailable for this journey.</p>}
    {state?.kind==="ok" && !state.prices.length && <p role="status" className="text-sm text-muted-foreground">No starting prices for this journey.</p>}
    {state?.kind==="ok" && [...state.prices].sort((a,b)=>a.price.minor-b.price.minor).map(p=><article key={p.type} data-testid="gettransfer-starting-price" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div><h3 className="font-semibold">{p.label}</h3><p className="text-xs text-muted-foreground">Passenger and luggage capacity not confirmed</p></div>
      <div className="flex items-center gap-4">
        <p className="font-display font-bold">From {formatMoney(p.price)}</p>
        <a href={PARTNER_LINKS.gettransfer} target="_blank" rel="sponsored noopener noreferrer" referrerPolicy="no-referrer"
           className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-sm font-semibold text-primary"
           onClick={()=>trackTransferEvent({name:"provider_click",data:{provider:"gettransfer",vehicle_category:p.category,currency:p.price.currency}})}>
          Check price <ArrowUpRight className="size-4" aria-hidden/>
        </a>
      </div>
    </article>)}
  </section>;
}
