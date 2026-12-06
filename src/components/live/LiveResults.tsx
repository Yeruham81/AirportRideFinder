import { useEffect, useState } from "react";
import { trackTransferEvent } from "@/lib/analytics";
import { ArrowUpRight, Briefcase, CarFront, SlidersHorizontal, UsersRound } from "lucide-react";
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
function categoryCount(quotes:number,starting:number){return starting?quotes+" offers + "+starting+" starting "+(starting===1?"price":"prices"):String(quotes);}
const control = "mt-1 block h-10 w-full rounded-lg border border-input bg-white px-3 text-sm";
function LiveBookingButton({ offer, onRefresh }: { offer: LiveOffer; onRefresh: () => void }) {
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
  const cls =
    "inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground";
  if (expired)
    return (
      <button className={cls} type="button" onClick={onRefresh}>
        Refresh price
      </button>
    );
  if (!url) return <span className="text-xs text-muted-foreground">Checking provider link…</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="sponsored noopener noreferrer"
      referrerPolicy="no-referrer"
      className={cls}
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
      Continue to {liveProviderName(offer.providerId)}{" "}
      <ArrowUpRight className="size-4" aria-hidden />
    </a>
  );
}
function LiveOfferRow({ offer, onRefresh }: { offer: LiveOffer; onRefresh: () => void }) {
  return (
    <article
      data-testid="live-offer"
      data-provider={offer.providerId}
      className="rounded-xl border bg-card p-4 shadow-card sm:p-5"
    >
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center">
        <div className="flex min-w-0 items-center gap-3">
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal">
            <CarFront className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h3 className="font-display font-bold">{offer.vehicleLabel}</h3>
            <p className="mt-1 text-sm font-semibold text-primary">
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
          <div className="flex flex-col gap-1">
            <LiveBookingButton offer={offer} onRefresh={onRefresh} />
            <p className="text-center text-[11px] text-muted-foreground">
              {offer.providerId==="intui"?"Confirm exact address, time and final price":offer.bookingScope === "route"
                ? "Choose your vehicle on the provider’s site"
                : "Book on the provider’s site"}
            </p>
          </div>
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
      <p className="-mt-2 text-xs text-muted-foreground">Prices in {vm.request.currency}{vm.startingTotal>0?" · From prices are filtered by displayed amount, not final price.":""}</p>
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
      {vm.startingTotal>0&&<p className="text-xs text-muted-foreground">Capacity filters exclude unconfirmed starting prices.</p>}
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
  economy_sedan: "from-emerald-50",
  standard_sedan: "from-sky-50",
  comfort_sedan: "from-cyan-50",
  business_sedan: "from-indigo-50",
  executive: "from-violet-50",
  minivan: "from-amber-50",
  minibus: "from-orange-50",
  unclassified: "from-slate-50",
};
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
  return (
    <section className="space-y-5" aria-label="Transfer search results">
      <div>
        <h1 className="font-display text-2xl font-extrabold">Airport transfer offers</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {r.from.label} → {r.to.label}
          <br />
          {r.date} · {r.time} local time · {livePassengerCount(r)} travellers · {r.luggage}{" "}
          suitcases{r.skiBags ? ` · ${r.skiBags} ski bags` : ""} · {r.currency}
        </p>
      </div>
      <div className="flex flex-wrap gap-2" aria-label="Provider responses">
        {vm.results.map((result) => (
          <p key={result.providerId} className="rounded-full border bg-card px-3 py-1.5 text-xs">
            <strong>{liveProviderName(result.providerId)}</strong> ·{" "}
            {result.status === "ok"
              ? `${result.offers.length} options`
              : result.status === "no_offers"
                ? "No offers for this journey"
                : result.status === "unsupported"
                  ? result.code === "extras" || result.code === "ski_unavailable"
                    ? "Requested extras unavailable"
                    : "These locations are not covered"
                  : "Temporarily unavailable"}
          </p>
        ))}
        {vm.startingTotal>0&&<p className="rounded-full border bg-card px-3 py-1.5 text-xs"><strong>GetTransfer</strong> · {vm.startingTotal} starting prices</p>}
      </div>
      {vm.startingTotal>0&&<p className="text-xs text-muted-foreground">GetTransfer From prices are indicative only; final price and passenger and luggage capacity must be confirmed on the provider’s site.</p>}
      {vm.results.some(result=>result.providerId==="intui"&&result.offers.length>0)&&<p className="text-xs text-muted-foreground">Intui prices are vehicle quotes; confirm the exact address, pickup or flight arrival time, and any additional charges on Intui.travel.</p>}
      {vm.partial && (
        <p role="status" className="text-sm text-muted-foreground">
          Some providers could not respond. Available offers are shown below.
        </p>
      )}
      <div className="grid gap-6 lg:grid-cols-[230px_minmax(0,1fr)]">
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-xl border bg-card p-4">
            <h2 className="mb-4 font-display font-bold">Filter offers</h2>
            <LiveFilterPanel vm={vm} onChange={onChange} />
          </div>
        </aside>
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">
              {vm.count} {vm.count === 1 ? "offer" : "offers"}
            </h2>
            {vm.startingCount>0&&<p className="text-sm text-muted-foreground">{vm.startingCount} starting {vm.startingCount===1?"price":"prices"}</p>}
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
          {vm.sections.length > 1 && (
            <nav aria-label="Vehicle categories" className="flex flex-wrap gap-2">
              {vm.sections.map((s) => (
                <a
                  key={s.category}
                  href={`#live-${s.category}`}
                  className="rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-primary"
                >
                  {s.label} ({categoryCount(s.offers.length,s.startingCount)})
                </a>
              ))}
            </nav>
          )}
          {vm.sections.map((section) => (
            <section
              key={section.category}
              id={`live-${section.category}`}
              className="scroll-mt-24 space-y-3"
            >
              <h3
                className={`rounded-lg border bg-gradient-to-r ${sectionColor[section.category]} to-white px-4 py-3 font-display font-bold`}
              >
                {section.label}{" "}
                <span className="ml-1 text-sm font-normal text-muted-foreground">
                  ({categoryCount(section.offers.length,section.startingCount)})
                </span>
              </h3>
              {(expanded.has(section.category) ? section.rows : section.rows.slice(0, 3)).map(row=>row.kind==="quote"?
                <LiveOfferRow key={row.id} offer={row.offer} onRefresh={onRefresh}/>:<GetTransferStartingPriceRow key={row.id} price={row.offer}/>)}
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
                    : `Show ${section.rows.length - 3} more ${section.label.toLowerCase()} ${section.startingCount?"options":"offers"}`}
                </button>
              )}
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}
