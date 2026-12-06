import { ArrowUpRight,Briefcase,CarFront,UsersRound } from "lucide-react";
import { formatMoney } from "@/domain/money";
import { PARTNER_LINKS } from "@/providers/affiliate-links";
import type { StartingPrice } from "@/providers/gettransfer/starting-prices";
import { trackTransferEvent } from "@/lib/analytics";

// Same layout as vehicle quote rows, but a distinct type and referral path.
// No implied vehicle, capacity, exact itinerary or confirmed final price.
export function GetTransferStartingPriceRow({price:p}:{price:StartingPrice}) {
  return <article data-testid="gettransfer-starting-price" data-provider="gettransfer" className="rounded-xl border bg-card p-4 shadow-card sm:p-5">
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center">
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal"><CarFront className="size-5" aria-hidden/></span>
        <div className="min-w-0"><h3 className="font-display font-bold">{p.label}</h3><p className="mt-1 text-sm font-semibold text-primary">GetTransfer</p></div>
      </div>
      <div className="space-y-1 text-sm text-muted-foreground">
        <p className="flex items-center gap-2"><UsersRound className="size-4 shrink-0" aria-hidden/>Passenger capacity not confirmed</p>
        <p className="flex items-center gap-2"><Briefcase className="size-4 shrink-0" aria-hidden/>Luggage capacity not confirmed</p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 lg:flex-col lg:items-end">
        <div className="lg:text-right"><p className="font-display text-3xl font-extrabold tabular-nums"><span className="text-base font-semibold">From </span>{formatMoney(p.price)}</p>
          <p className="text-xs text-muted-foreground">{p.price.currency} · starting price · one way</p></div>
        <div className="flex flex-col gap-1">
          <a href={PARTNER_LINKS.gettransfer} target="_blank" rel="sponsored noopener noreferrer" referrerPolicy="no-referrer"
             className="inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-4 text-sm font-bold text-primary"
             onClick={()=>trackTransferEvent({name:"provider_click",data:{provider:"gettransfer",vehicle_category:p.category,currency:p.price.currency}})}>
            Check price on GetTransfer <ArrowUpRight className="size-4" aria-hidden/>
          </a>
          <p className="text-center text-[11px] text-muted-foreground">Enter trip details to confirm final price</p>
        </div>
      </div>
    </div>
  </article>;
}
