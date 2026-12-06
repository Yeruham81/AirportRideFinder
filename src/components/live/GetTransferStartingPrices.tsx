import { ArrowUpRight } from "lucide-react";
import { formatMoney } from "@/domain/money";
import { PARTNER_LINKS } from "@/providers/affiliate-links";
import type { StartingPrice } from "@/providers/gettransfer/starting-prices";
import { trackTransferEvent } from "@/lib/analytics";

// Render only prices returned for the committed search. No independent call,
// cache, or refresh button. Keep starting prices distinct from vehicle quotes.
export function GetTransferStartingPrices({prices}:{prices:readonly StartingPrice[]}) {
  if(!prices.length)return null;
  return <section aria-label="GetTransfer starting prices" className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
    <h2 className="font-display text-lg font-bold">GetTransfer starting prices</h2>
    <p className="text-sm text-muted-foreground">Starting prices only. Enter your trip details on GetTransfer to confirm the final price and capacity.</p>
    {[...prices].sort((a,b)=>a.price.minor-b.price.minor).map(p=><article key={p.type} data-testid="gettransfer-starting-price" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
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
