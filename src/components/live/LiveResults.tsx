import { useEffect, useMemo, useState } from "react";
import { trackTransferEvent } from "@/lib/analytics";
import { ArrowUpRight, ArrowUp, Briefcase, SlidersHorizontal, UsersRound } from "lucide-react";
import { COMPARISON_QUOTE_MAX_AGE_MS } from "@/domain/quote-lifetime";
import { VehicleIcon, shortCategory, providerStyle, bookingClass } from "./VehicleIcon";
import { GetTransferStartingPriceRow } from "./GetTransferStartingPrices";
import type { LiveOffer } from "@/domain/live";
import { livePassengerCount, liveProviderName } from "@/domain/live";
import { formatMoney } from "@/domain/money";
import { CATEGORY_LABEL } from "@/domain/vehicle-taxonomy";
import { resolveBookingLink } from "@/redirect/redirect";
import type { LiveSearchParams } from "@/search/live-validation";
import type { LiveViewModel,FilterProviderId } from "@/search/live-view-model";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const providerLabel=(id:FilterProviderId)=>id==="gettransfer"?"GetTransfer":liveProviderName(id);
function categoryCount(quotes:number,starting:number){return quotes+starting;}
const control = "mt-1 block h-10 w-full rounded-lg border border-input bg-white px-3 text-sm";
function LiveBookingButton({ offer }: { offer: LiveOffer }) {
  const [url, setUrl] = useState<string | null>(null);
  const [expired, setExpired] = useState(Date.now() >= offer.expiresAt);
  useEffect(() => {
    let active = true;
    setUrl(null);
    setExpired(Date.now() >= offer.expiresAt);
    const ref =
      offer.providerId === "transferise"
        ? {
            source: "transferise_live" as const,
            providerId: "transferise" as const,
            actionable: true,
            bookingUrl: offer.bookingUrl,
            quotedAt: offer.quotedAt,
          }
        : offer.providerId==="intui"
          ? {source:"intui_live" as const,providerId:"intui" as const,actionable:true,bookingUrl:offer.bookingUrl,quotedAt:offer.quotedAt,expiresAt:offer.expiresAt}
          : {
            source: "public_live" as const,
            providerId: "alps2alps" as const,
            actionable: true,
            bookingUrl: offer.bookingUrl,
            quotedAt: offer.quotedAt,
            expiresAt: offer.expiresAt,
          };
    void resolveBookingLink(ref).then((result) => {
      if (active && result.kind === "url") setUrl(result.url);
    });
    const timer = setTimeout(
      () => {
        if (active) setExpired(true);
      },
      Math.max(0, offer.expiresAt - Date.now()),
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [offer]);
  if (expired) return null;
  if (!url) return null;
  return (
    <a
      href={url}
      target="_blank"
      rel="sponsored noopener noreferrer"
      referrerPolicy="no-referrer"
      className={bookingClass}
      onClick={(event) => {
        if (Date.now() >= offer.expiresAt) {
          event.preventDefault();
          setExpired(true);
          return;
        }
        if (!event.defaultPrevented) trackTransferEvent({ name: "provider_click", data: {
          provider: offer.providerId,
          vehicle_category: offer.category,
          currency: offer.price.currency,
        } });
      }}
    >
      Book on {liveProviderName(offer.providerId)}{" "}
      <ArrowUpRight className="size-4" aria-hidden />
    </a>
  );
}
function LiveOfferRow({ offer }: { offer: LiveOffer }) {
  return (
    <article
      data-testid="live-offer"
      data-provider={offer.providerId}
      className={`rounded-xl border border-l-4 bg-card p-4 shadow-sm sm:p-5 ${providerStyle[offer.providerId].split(" ")[0]}`}
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary">
            <VehicleIcon category={offer.category} label={offer.vehicleLabel}/>
          </span>
          <div className="min-w-0">
            <h3 className="font-display font-bold">{offer.vehicleLabel}</h3>
            <p className={`mt-1 inline-block rounded-md px-2 py-1 text-xs font-bold ${providerStyle[offer.providerId]}`}>
              {liveProviderName(offer.providerId)}
            </p>
          </div>
        </div>
        <div className="space-y-1 text-sm text-muted-foreground">
          <p className="flex items-center gap-2">
            <UsersRound className="size-4" aria-hidden />
            {offer.maxPassengers !== null
              ? `Up to ${offer.maxPassengers} passengers`
              : "Requested group size confirmed"}
          </p>
          <p className="flex items-center gap-2">
            <Briefcase className="size-4" aria-hidden />
            {offer.maxLuggage !== null
              ? `Up to ${offer.maxLuggage} bags`
              : `${offer.confirmedBags} suitcases confirmed`}
          </p>
          {offer.bagMode === "winter" && (
            <p className="text-xs">Suitcases and ski bags are counted together.</p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 lg:flex-col lg:items-end">
          <div className="lg:text-right">
            <p className="font-display text-3xl font-extrabold tabular-nums">
              {formatMoney(offer.price)}
            </p>
            <p className="text-xs text-muted-foreground">
              {offer.price.currency} · per vehicle · one way
            </p>
          </div>
          <LiveBookingButton offer={offer} />
        </div>
      </div>
    </article>
  );
}
function LiveFilterPanel({
  vm,
  onChange,
}: {
  vm: LiveViewModel;
  onChange: (patch: Partial<LiveSearchParams>) => void;
}) {
  const f = vm.filters;
  return (
    <div className="space-y-4">
      <label className="block text-sm font-semibold">
        Vehicle category
        <select
          className={control}
          value={f.category}
          onChange={(e) => onChange({ cat: e.target.value })}
        >
          <option value="all">All categories</option>
          {f.category !== "all" && !vm.categories.some((c) => c.value === f.category) && (
            <option value={f.category}>
              {CATEGORY_LABEL[f.category as keyof typeof CATEGORY_LABEL]} (0)
            </option>
          )}
          {vm.categories.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label} ({categoryCount(c.count,c.startingCount)})
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-semibold">
        Provider
        <select
          className={control}
          value={f.provider}
          onChange={(e) => onChange({ provider: e.target.value })}
        >
          <option value="all">All providers</option>
          {f.provider !== "all" &&
            !vm.providers.includes(f.provider as FilterProviderId) && (
              <option value={f.provider}>
                {providerLabel(f.provider as FilterProviderId)} (0)
              </option>
            )}
          {vm.providers.map((id) => (
            <option key={id} value={id}>
              {providerLabel(id)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-sm font-semibold">
          Min. price
          <input
            aria-label="Minimum price"
            className={control}
            type="number"
            min="0"
            step="0.01"
            value={f.min}
            onChange={(e) => onChange({ min: e.target.value || undefined })}
          />
        </label>
        <label className="block text-sm font-semibold">
          Max. price
          <input
            aria-label="Maximum price"
            className={control}
            type="number"
            min="0"
            step="0.01"
            value={f.max}
            onChange={(e) => onChange({ max: e.target.value || undefined })}
          />
        </label>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">Prices in {vm.request.currency}</p>
      {vm.priceError && (
        <p role="alert" className="text-xs text-destructive">
          Enter a valid price range with up to two decimal places.
        </p>
      )}
      <label className="block text-sm font-semibold">
        Minimum seats
        <select
          className={control}
          value={f.minPassengers}
          onChange={(e) => onChange({ minpax: Number(e.target.value) })}
        >
          <option value={0}>Any</option>
          {Array.from({ length: 16 }, (_, i) => i + 1).map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-semibold">
        Minimum bags
        <select
          className={control}
          value={f.minBags}
          onChange={(e) => onChange({ minbags: Number(e.target.value) })}
        >
          <option value={0}>Any</option>
          {Array.from({ length: 16 }, (_, i) => i + 1).map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="text-sm font-semibold text-primary underline"
        onClick={() =>
          onChange({
            cat: undefined,
            provider: undefined,
            min: undefined,
            max: undefined,
            minpax: undefined,
            minbags: undefined,
          })
        }
      >
        Reset filters
      </button>
    </div>
  );
}
const sectionColor: Record<string, string> = {
 economy_sedan:"border-emerald-200 bg-emerald-50",
 standard_sedan:"border-sky-200 bg-sky-50",
 comfort_sedan:"border-cyan-200 bg-cyan-50",
 business_sedan:"border-indigo-200 bg-indigo-50",
 executive:"border-violet-200 bg-violet-50",
 minivan:"border-amber-200 bg-amber-50",
 minibus:"border-orange-200 bg-orange-50",
 unclassified:"border-slate-200 bg-slate-50",
};
function CategoryNav({sections,label}:{sections:LiveViewModel["sections"];label:string}){
 return <nav aria-label={label} className="flex flex-wrap gap-2">
 {sections.map(s=><a key={s.category} href={`#live-${s.category}`} className="rounded-full border bg-card px-3 py-1.5 text-sm font-semibold text-primary hover:bg-accent">{shortCategory[s.category]}</a>)}
 </nav>;
}
export function LiveResults({
  vm,
  onChange,
  onRefresh,
}: {
  vm: LiveViewModel;
  onChange: (patch: Partial<LiveSearchParams>) => void;
  onRefresh: () => void;
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterKey = JSON.stringify(vm.filters);
  useEffect(() => {
    setExpanded(new Set());
  }, [filterKey, vm.request]);
  const r = vm.request;
  const deadline=useMemo(()=>Math.min(Date.now()+COMPARISON_QUOTE_MAX_AGE_MS,...vm.results.flatMap(result=>result.offers.map(o=>o.expiresAt))),[vm.results,vm.startingPrices]);
  const [,tick]=useState(0);
  useEffect(()=>{const timer=setTimeout(()=>tick(n=>n+1),Math.max(0,deadline-Date.now()));return()=>clearTimeout(timer);},[deadline]);
  const expired=Date.now()>=deadline;
  const total=vm.count+vm.startingCount;
  return (
    <section id="live-results-top" className="scroll-mt-24 space-y-5" aria-label="Transfer search results">
      <div>
        <h1 className="font-display text-2xl font-extrabold">Airport transfer offers</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {r.from.label} → {r.to.label}
          <br />
          {r.date} · {r.time} local time · {livePassengerCount(r)} travellers · {r.luggage}{" "}
          suitcases{r.skiBags ? ` · ${r.skiBags} ski bags` : ""} · {r.currency}
        </p>
      </div>
      {expired ? <div role="status" className="rounded-xl border bg-card p-5"><p>These offers have expired.</p><button type="button" className="mt-3 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground" onClick={onRefresh}>Update offers</button></div> : <div className="grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-xl border bg-card p-4">
            <h2 className="mb-4 font-display font-bold">Filter offers</h2>
            <LiveFilterPanel vm={vm} onChange={onChange} />
          </div>
        </aside>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">
              {total} {total === 1 ? "offer" : "offers"}
            </h2>
            <div className="flex gap-2">
              <Sheet open={filtersOpen} onOpenChange={setFiltersOpen}>
                <SheetTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-3 text-sm font-semibold lg:hidden"
                  >
                    <SlidersHorizontal className="size-4" aria-hidden />
                    Filters
                  </button>
                </SheetTrigger>
                <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl">
                  <SheetHeader>
                    <SheetTitle>Filter offers</SheetTitle>
                  </SheetHeader>
                  <LiveFilterPanel vm={vm} onChange={onChange} />
                </SheetContent>
              </Sheet>
              <label className="sr-only" htmlFor="live-sort">
                Sort offers
              </label>
              <select
                id="live-sort"
                className="h-10 rounded-lg border bg-card px-3 text-sm"
                value={vm.filters.sort}
                onChange={(e) => onChange({ sort: e.target.value })}
              >
                <option value="price_asc">Price: lowest first</option>
                <option value="price_desc">Price: highest first</option>
              </select>
            </div>
          </div>
          {vm.empty && (
            <div role="status" className="rounded-xl border border-dashed bg-card p-8 text-center">
              <h3 className="font-display text-lg font-bold">
                {vm.allFailed
                  ? "Providers are temporarily unavailable"
                  : vm.empty === "filters"
                    ? "No offers match your filters"
                    : "No offers for this journey"}
              </h3>
              <p className="mt-2 text-sm text-muted-foreground">
                {vm.empty === "filters"
                  ? "Adjust the filters to see the available options."
                  : "Try a different pickup time, destination or group size."}
              </p>
              {vm.allFailed && (
                <button
                  type="button"
                  onClick={onRefresh}
                  className="mt-3 text-sm font-semibold text-primary underline"
                >
                  Try again
                </button>
              )}
            </div>
          )}
          {vm.sections.length > 1 && <CategoryNav sections={vm.sections} label="Vehicle categories"/>}
          {vm.sections.map((section) => (
            <section
              key={section.category}
              id={`live-${section.category}`}
              className={`scroll-mt-24 overflow-hidden rounded-2xl border ${sectionColor[section.category]} p-3 sm:p-4 space-y-3`}
            >
              <h3
                className="flex items-center gap-3 px-1 py-2 font-display text-lg font-extrabold"
              >
                <VehicleIcon category={section.category}/> {section.label}{" "}
                <span className="ml-1 text-sm font-normal text-muted-foreground">
                  ({categoryCount(section.offers.length,section.startingCount)})
                </span>
              </h3>
              {(expanded.has(section.category) ? section.rows : section.rows.slice(0, 3)).map(row=>row.kind==="quote"?
                <LiveOfferRow key={row.id} offer={row.offer}/>:<GetTransferStartingPriceRow key={row.id} price={row.offer}/>)}
              {section.rows.length > 3 && (
                <button
                  type="button"
                  aria-expanded={expanded.has(section.category)}
                  className="text-sm font-semibold text-primary underline"
                  onClick={() =>
                    setExpanded((old) => {
                      const next = new Set(old);
                      if (next.has(section.category)) next.delete(section.category);
                      else next.add(section.category);
                      return next;
                    })
                  }
                >
                  {expanded.has(section.category)
                    ? "Show fewer"
                    : `Show ${section.rows.length - 3} more ${section.label.toLowerCase()} offers`}
                </button>
              )}
            </section>
          ))}
          {vm.sections.length>0&&<div className="space-y-3 border-t pt-5"><a href="#live-results-top" className="inline-flex items-center gap-2 rounded-lg border bg-card px-4 py-2 text-sm font-semibold text-primary"><ArrowUp className="size-4" aria-hidden/>Back to top</a>{vm.sections.length>1&&<CategoryNav sections={vm.sections} label="Jump to category"/>}</div>}
        </div>
      </div>}
    </section>
  );
}
