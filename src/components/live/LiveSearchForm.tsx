import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ArrowLeftRight, Search } from "lucide-react";
import type { LiveLocation, LiveSearchAvailability } from "@/domain/live";
import { defaultPickupDate, todayInTimeZone } from "@/domain/time";
import { TransferiseLocationAutocomplete } from "@/components/transferise/TransferiseLocationAutocomplete";
import { transferisePickupZoneOptions } from "@/providers/transferise/locations";
import { loadLiveAlpsCatalog, searchLiveLocations } from "@/search/live-locations";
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
  const [timeZone, setTimeZone] = useState(selected?.from.timeZone ?? initial.tz ?? "");
  const [zones, setZones] = useState<{ value: string; label: string }[]>([]);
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
  useEffect(() => {
    setZones(transferisePickupZoneOptions());
  }, []);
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
      setTimeZone(selected.from.timeZone ?? initial.tz ?? "");
    }
  }, [selected, initial.tz]);
  const search = useCallback(
    (query: string) => searchLiveLocations(query, availability.providers),
    [availability.providers],
  );
  function edit() {
    edited.current = true;
    setFeedback(null);
    onEditing?.();
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !from || !to || !availability.enabled) return;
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
      await navigate({ to: "/search", search: liveSearchParams(built.request) });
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
            search={search}
            onSelected={(place) => {
              edit();
              setFrom(place);
              setTimeZone(place?.timeZone ?? "");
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
              setTimeZone(to?.timeZone ?? "");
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
            search={search}
            onSelected={(place) => {
              edit();
              setTo(place);
            }}
          />
        </div>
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
        {from && !from.timeZone && (
          <label className="block max-w-lg text-sm font-semibold">
            Local pickup time zone
            <select
              className={input}
              value={timeZone}
              required
              onChange={(event) => {
                edit();
                setTimeZone(event.target.value);
              }}
            >
              <option value="">Choose the time zone at pickup</option>
              {zones.map((zone) => (
                <option key={zone.value} value={zone.value}>
                  {zone.label}
                </option>
              ))}
            </select>
          </label>
        )}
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
          {from?.timeZone && (
            <p className="text-xs text-muted-foreground">
              Pickup times are local · {from.timeZone.replaceAll("_", " ")}
            </p>
          )}
          <button
            type="submit"
            disabled={!from || !to || !timeZone || from.id === to.id || busy}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-50 sm:ml-auto sm:w-auto"
          >
            <Search className="size-4" aria-hidden />{" "}
            {busy ? "Opening search…" : "Search transfers"}
          </button>
        </div>
      </fieldset>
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
