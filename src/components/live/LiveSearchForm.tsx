import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, Search } from "lucide-react";
import type { LiveLocation, LiveSearchAvailability } from "@/domain/live";
import { defaultPickupDate, todayInTimeZone } from "@/domain/time";
import { TransferiseLocationAutocomplete } from "@/components/transferise/TransferiseLocationAutocomplete";
import { validTransferisePickupZone } from "@/providers/transferise/locations";
import { loadLiveAlpsCatalog, searchLiveLocations } from "@/search/live-locations";
import { resolveGlobalPickupTimeZone } from "@/search/global-location.functions";
import { commitGlobalSearch } from "@/search/global-search-intent";
import { quoteReadyLocation, searchGlobalSuggestions, searchLocalAirports } from "@/search/global-location-ui";
import {
  buildLiveRequest,
  liveSearchParams,
  type LiveSearchParams,
} from "@/search/live-validation";

const input =
  "mt-1 block h-11 w-full rounded-lg border border-input bg-white px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary";
export function LiveSearchForm({
  availability,
  initial = {},
  selected,
  onEditing,
}: {
  availability: LiveSearchAvailability;
  initial?: LiveSearchParams;
  selected?: { from: LiveLocation; to: LiveLocation } | null;
  onEditing?: () => void;
}) {
  const navigate = useNavigate();
  const edited = useRef(false);
  const [from, setFrom] = useState<LiveLocation | null>(selected?.from ?? null);
  const [to, setTo] = useState<LiveLocation | null>(selected?.to ?? null);
  const [date, setDate] = useState(initial.date ?? defaultPickupDate("UTC"));
  const [time, setTime] = useState(initial.time ?? "14:00");
  const [zoneLookup,setZoneLookup]=useState<{place:LiveLocation;zone:string|null}|null>(null);
  const [zoneAttempt,setZoneAttempt]=useState(0);
  const knownZone=from?.timeZone&&validTransferisePickupZone(from.timeZone)?from.timeZone:"";
  const timeZone=knownZone||(zoneLookup?.place===from?zoneLookup?.zone??"":"");
  const [adults, setAdults] = useState(initial.pax ?? 2);
  const [children, setChildren] = useState(initial.children ?? 0);
  const [infants, setInfants] = useState(initial.infants ?? 0);
  const [seats, setSeats] = useState(initial.seats ?? 0);
  const [boosters, setBoosters] = useState(initial.boosters ?? 0);
  const [bags, setBags] = useState(initial.bags ?? 2);
  const [skis, setSkis] = useState(initial.skis ?? 0);
  const [currency, setCurrency] = useState(initial.currency ?? "EUR");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [swap, setSwap] = useState(0);
  const [busy, setBusy] = useState(false);
  // Warm the shared catalog on location input focus, not on page load.
  const warmLocationCatalog = useCallback(() => {
    if (availability.enabled && availability.providers.includes("alps2alps")) {
      void loadLiveAlpsCatalog().catch(() => {});
    }
  }, [availability.enabled, availability.providers]);
  useEffect(() => {
    if (selected && !edited.current) {
      setFrom(selected.from);
      setTo(selected.to);
    }
  }, [selected]);
  const preview = availability.globalLocationPreview === true;
  const globalQuotes = preview && availability.globalLocationQuotes === true;
  useEffect(()=>{
    setZoneLookup(null);
    if(!availability.enabled||!globalQuotes||!from?.global||knownZone)return;
    let active=true;
    void resolveGlobalPickupTimeZone({data:{id:from.id,query:from.searchQuery,mode:from.global.mode??"autocomplete",
      ...(from.global.countryBias?{countryBias:from.global.countryBias}:{})}}).then(result=>{
        if(active)setZoneLookup({place:from,zone:result.kind==="ok"&&validTransferisePickupZone(result.zone)?result.zone:null});
      }).catch(()=>{if(active)setZoneLookup({place:from,zone:null});});
    return()=>{active=false;};
  },[from,knownZone,globalQuotes,availability.enabled,zoneAttempt]);
  const search = useCallback(
    (query: string) => searchLiveLocations(query, availability.providers),
    [availability.providers],
  );
  const pickupSearch = useCallback((query: string) => searchGlobalSuggestions(query, availability.providers, to?.global?.countryCode), [availability.providers, to?.global?.countryCode]);
  const destinationSearch = useCallback((query: string) => searchGlobalSuggestions(query, availability.providers, from?.global?.countryCode), [availability.providers, from?.global?.countryCode]);
  const pickupEarly = useCallback((query: string) => searchLocalAirports(query, to?.global?.countryCode), [to?.global?.countryCode]);
  const destinationEarly = useCallback((query: string) => searchLocalAirports(query, from?.global?.countryCode), [from?.global?.countryCode]);
  const pickupFallback = useCallback((query: string) => searchGlobalSuggestions(query, availability.providers, to?.global?.countryCode, "forward"), [availability.providers, to?.global?.countryCode]);
  const destinationFallback = useCallback((query: string) => searchGlobalSuggestions(query, availability.providers, from?.global?.countryCode, "forward"), [availability.providers, from?.global?.countryCode]);
  const note = (place: LiveLocation) => place.global && !globalQuotes ? "Location preview — quotes not enabled" :
    globalQuotes&&(availability.intuiComparison||availability.getTransferStartingPrices)&&!place.global?"Limited provider coverage":null;
  const hasPreviewSelection = !globalQuotes && (!!from?.global || !!to?.global);
  function edit() {
    edited.current = true;
    setFeedback(null);
    onEditing?.();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !from || !to || !timeZone || !availability.enabled || !quoteReadyLocation(from, globalQuotes) || !quoteReadyLocation(to, globalQuotes)) return;
    const built = buildLiveRequest(
      {
        from: from.id,
        to: to.id,
        date,
        time,
        tz: timeZone,
        pax: adults,
        children,
        infants,
        seats,
        boosters,
        bags,
        skis,
        currency,
      },
      from,
      to,
    );
    if (built.kind !== "ok") {
      setFeedback(built.message);
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const params=liveSearchParams(built.request);
      await navigate({ to: "/search", search: from.global||to.global?commitGlobalSearch(params):params });
    } catch {
      setFeedback("The search could not be opened. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const number = (label: string, value: number, set: (n: number) => void, min = 0) => (
    <label className="block text-sm font-semibold">
      {label}
      <select
        className={input}
        value={value}
        onChange={(event) => {
          edit();
          set(Number(event.target.value));
        }}
      >
        {Array.from({ length: 17 - min }, (_, index) => index + min).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label="Search airport transfers"
      className="space-y-4 rounded-2xl border bg-card p-4 shadow-card sm:p-5"
    >
      <fieldset disabled={!availability.enabled || busy} className="space-y-4 disabled:opacity-60">
        <legend className="sr-only">Search transfer prices</legend>
        <div className="grid items-start gap-3 md:grid-cols-[1fr_auto_1fr]">
          <TransferiseLocationAutocomplete<LiveLocation>
            key={`from-${swap}`}
            label="Pickup location"
            selected={from}
            providerLabel="provider"
            minCharacters={1}
            diagnostics={false}
            onInputChange={edit}
            onInputFocus={warmLocationCatalog}
            search={preview ? pickupSearch : search}
            {...(preview ? { earlySearch: pickupEarly, fallbackSearch: pickupFallback, optionNote: note, cacheContext: to?.global?.countryCode ?? "" } : {})}
            onSelected={(place) => {
              edit();
              setFrom(place);
            }}
          />
          <button
            type="button"
            disabled={!from || !to}
            aria-label="Swap pickup and destination"
            onClick={() => {
              edit();
              setFrom(to);
              setTo(from);
              setSwap((v) => v + 1);
            }}
            className="mx-auto inline-flex size-10 items-center justify-center rounded-full border text-primary disabled:opacity-40 md:mt-7"
          >
            <ArrowLeftRight className="size-4" aria-hidden />
          </button>
          <TransferiseLocationAutocomplete<LiveLocation>
            key={`to-${swap}`}
            label="Destination"
            selected={to}
            providerLabel="provider"
            minCharacters={1}
            diagnostics={false}
            onInputChange={edit}
            onInputFocus={warmLocationCatalog}
            search={preview ? destinationSearch : search}
            {...(preview ? { earlySearch: destinationEarly, fallbackSearch: destinationFallback, optionNote: note, cacheContext: from?.global?.countryCode ?? "" } : {})}
            onSelected={(place) => {
              edit();
              setTo(place);
            }}
          />
        </div>
        {hasPreviewSelection && <p role="status" className="text-sm text-muted-foreground">This location is available for location testing only. Select a provider location to search prices.</p>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <label className="block text-sm font-semibold">
            Pickup date
            <input
              type="date"
              className={input}
              required
              value={date}
              min={todayInTimeZone(timeZone || "UTC")}
              onChange={(event) => {
                edit();
                setDate(event.target.value);
              }}
            />
          </label>
          <label className="block text-sm font-semibold">
            Pickup time (local)
            <input
              type="time"
              className={input}
              required
              value={time}
              onChange={(event) => {
                edit();
                setTime(event.target.value);
              }}
            />
          </label>
          {number("Adults", adults, setAdults, 1)}
          {number("Suitcases", bags, setBags)}
          <label className="block text-sm font-semibold">
            Currency
            <select
              className={input}
              value={currency}
              onChange={(event) => {
                edit();
                setCurrency(event.target.value);
              }}
            >
              {["EUR", "GBP", "USD"].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        {from&&!timeZone&&!hasPreviewSelection&&(from.global&&globalQuotes?(
          zoneLookup?.place===from?<p role="status" className="text-sm text-muted-foreground">Unable to determine the pickup time zone. <button type="button" className="font-semibold text-primary underline" onClick={()=>{setZoneLookup(null);setZoneAttempt(n=>n+1);}}>Try again</button></p>:<p role="status" className="text-sm text-muted-foreground">Determining local pickup time…</p>
        ):<p role="status" className="text-sm text-muted-foreground">Choose another pickup location with a known local time.</p>)}
        <details
          className="rounded-lg border bg-secondary/40 p-3"
          open={children + infants + seats + boosters + skis > 0 || undefined}
        >
          <summary className="cursor-pointer text-sm font-semibold text-primary">
            Children, child seats and ski bags
          </summary>
          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-5">
            {number("Children", children, setChildren)}
            {number("Infants", infants, setInfants)}
            {number("Child seats", seats, setSeats)}
            {number("Booster seats", boosters, setBoosters)}
            {number("Ski / snowboard bags", skis, setSkis)}
          </div>
        </details>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {timeZone && (
            <p className="text-xs text-muted-foreground">
              Pickup times are local · {timeZone.replaceAll("_", " ")}
            </p>
          )}
          <button
            type="submit"
            disabled={!from || !to || !timeZone || from.id === to.id || busy || hasPreviewSelection}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-50 sm:ml-auto sm:w-auto"
          >
            <Search className="size-4" aria-hidden />{" "}
            {busy ? "Opening search…" : "Search transfers"}
          </button>
        </div>
      </fieldset>
        {preview && (
          <p data-testid="location-attribution" className="border-t pt-2 text-[11px] leading-relaxed text-muted-foreground">
            Location search by <a href="https://www.geoapify.com/" rel="noopener noreferrer" target="_blank" className="underline">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer" target="_blank" className="underline">OpenStreetMap contributors</a> · <a href="https://ourairports.com/data/" rel="noopener noreferrer" target="_blank" className="underline">OurAirports</a>
          </p>
        )}

      {!availability.enabled && (
        <p role="status" className="text-sm text-muted-foreground">
          Live search is being prepared. Please check back shortly.
        </p>
      )}
      {feedback && (
        <p role="alert" className="text-sm text-destructive">
          {feedback}
        </p>
      )}
    </form>
  );
}
