import { useEffect, useId, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import {
  TRANSFERISE_AUTOCOMPLETE_MIN,
  type TransferisePlaceSuggestions,
  type TransferiseSelectablePlace,
} from "@/providers/transferise/locations";

const DEBOUNCE_MS = 350;
const CACHE_MS = 5 * 60_000;
const normalize = (value: string) =>
  value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

// Keep each distinct geographic detail once, without altering the selected record.
function compactLocationDetails(place:TransferiseSelectablePlace):string {
  const fold=(v:string)=>normalize(v).replace(/[^\p{L}\p{N}]+/gu," ").trim();
  const seen=[fold(place.name)];
  const details:string[]=[];
  const add=(value:string|null)=>{
    const text=value?.trim();if(!text)return;
    const key=fold(text);if(!key||seen.some(v=>(" "+v+" ").includes(" "+key+" ")))return;
    seen.push(key);details.push(text);
  };
  let label=place.label.trim();
  if(normalize(label).startsWith(normalize(place.name))) {
    const rest=label.slice(place.name.length);
    if(!rest||/^[\s,(·–-]/.test(rest))label=rest.replace(/^[\s,·–-]+/,"");
  }
  for(const part of label.split(/\s*[·,]\s*/))add(part);
  add(place.kind.replaceAll("_"," "));
  add(place.iata);
  let country=place.country;
  if(country&&/^[A-Za-z]{2}$/.test(country)){
    try{country=new Intl.DisplayNames(["en"],{type:"region"}).of(country.toUpperCase())??country;}catch{}
  }
  add(country);
  return details.join(" · ");
}
/** No invented locations; text is never accepted as a selected place. */
export function TransferiseLocationAutocomplete<
  T extends TransferiseSelectablePlace = TransferiseSelectablePlace,
>({
  label,
  selected,
  onSelected,
  search,
  disabled = false,
  providerLabel = "Transferise",
  minCharacters = TRANSFERISE_AUTOCOMPLETE_MIN,
  diagnostics = true,
  onInputChange,
  onInputFocus,
  earlySearch,
  fallbackSearch,
  cacheContext = "",
  optionNote,
}: {
  label: string;
  selected: T | null;
  providerLabel?: string;
  minCharacters?: number;
  diagnostics?: boolean;
  onInputChange?: () => void;
  onInputFocus?: () => void;
  onSelected: (place: T | null) => void;
  search: (
    query: string,
  ) => Promise<
    { kind: "ok"; places: T[] } | Extract<TransferisePlaceSuggestions, { kind: "error" }>
  >;
  disabled?: boolean;
  earlySearch?: (query: string) => Promise<{ kind: "ok"; places: T[] } | Extract<TransferisePlaceSuggestions, { kind: "error" }>>;
  fallbackSearch?: (query: string) => Promise<{ kind: "ok"; places: T[] } | Extract<TransferisePlaceSuggestions, { kind: "error" }>>;
  cacheContext?: string;
  optionNote?: (place: T) => string | null;
}) {
  const id = useId();
  const [term, setTerm] = useState(selected?.label ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<{
    query: string;
    result: { kind: "ok"; places: T[] } | Extract<TransferisePlaceSuggestions, { kind: "error" }>;
  } | null>(null);
  const [forward, setForward] = useState(false);
  const [early, setEarly] = useState<{ query: string; places: T[] } | null>(null);
  const generation = useRef(0);
  const cache = useRef(new Map<string, { places: T[]; until: number }>());
  const query = term.trim();
  const cacheKey = cacheContext + "|" + (forward ? "forward" : "auto") + "|" + normalize(query);
  const searchTerm = normalize(query);

  useEffect(() => {
    if (selected) setTerm(selected.label);
  }, [selected]);

  useEffect(() => {
    const request = ++generation.current;
    let active = true;
    setLoading(false);
    if (disabled || !open || query.length < minCharacters || (selected && selected.label === term))
      return;
    const hit = cache.current.get(cacheKey);
    if (hit && hit.until > Date.now()) {
      setResponse({ query: cacheKey, result: { kind: "ok", places: hit.places } });
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => {
      if (earlySearch && !forward) {
        void earlySearch(query).then(result => {
          if (active && request === generation.current && result.kind === "ok")
            setEarly({ query: cacheKey, places: result.places });
        }).catch(() => {});
      }
      void (forward && fallbackSearch ? fallbackSearch(query) : search(query))
        .then((result) => {
          if (!active || request !== generation.current) return;
          setResponse({ query: cacheKey, result });
          setActive(-1);
          if (result.kind === "ok") {
            if (cache.current.size >= 30) cache.current.delete(cache.current.keys().next().value!);
            cache.current.set(cacheKey, { places: result.places, until: Date.now() + CACHE_MS });
          }
        })
        .catch(() => {
          if (active && request === generation.current)
            setResponse({ query: cacheKey, result: { kind: "error", code: "request_failed" } });
        })
        .finally(() => {
          if (active && request === generation.current) setLoading(false);
        });
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      active = false;
    };
  }, [query, cacheKey, term, open, disabled, selected, search, minCharacters, earlySearch, fallbackSearch, forward]);

  const suggestions = new Map<string, T>();
  // Independent airport matches must not be hidden by the remote 30-row cap.
  if (early?.query === cacheKey) {
    for (const place of early.places) suggestions.set(place.id, place);
  }
  if (response?.query === cacheKey && response.result.kind === "ok") {
    for (const place of response.result.places) if(!suggestions.has(place.id)) suggestions.set(place.id, place);
  }
  if (query.length > 0 && !earlySearch) {
    // A short-query empty reply must not hide known matching database records
    // returned by an earlier, longer query. Fresh results take precedence.
    for (const entry of cache.current.values())
      if (entry.until > Date.now()) {
        for (const place of entry.places)
          if (
            !suggestions.has(place.id) &&
            normalize(place.label + " " + place.name).includes(searchTerm)
          )
            suggestions.set(place.id, place);
      }
  }
  const matches = [...suggestions.values()].slice(0, 30);
  const error =
    response?.query === cacheKey && response.result.kind === "error" ? response.result : null;
  const awaitingResponse =
    query.length >= minCharacters && response?.query !== cacheKey && !selected;
  const show = open && query.length > 0 && !disabled;

  function edit(value: string) {
    onInputChange?.();
    generation.current++;
    setTerm(value);
    setForward(false);
    setEarly(null);
    setResponse(null);
    setActive(-1);
    setOpen(true);
    setLoading(false);
    if (selected !== null) onSelected(null);
  }
  function choose(place: T) {
    generation.current++;
    setTerm(place.label);
    setOpen(false);
    setActive(-1);
    setLoading(false);
    onSelected(place);
  }

  return (
    <div className="relative min-w-0 space-y-2">
      <label htmlFor={id + "-input"} className="block text-sm font-semibold">
        {label}
      </label>
      <input
        id={id + "-input"}
        role="combobox"
        type="text"
        value={term}
        disabled={disabled}
        required
        maxLength={100}
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={show}
        aria-controls={id + "-list"}
        aria-describedby={selected && diagnostics ? id + "-selection" : undefined}
        aria-busy={loading}
        aria-activedescendant={
          show && active >= 0 && matches[active] ? id + "-option-" + active : undefined
        }
        placeholder={diagnostics?"Start typing an airport, hotel or destination…":"Airport, hotel or address"}
        className="block h-11 w-full rounded-lg border border-input bg-white px-3 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        onChange={(event) => edit(event.target.value)}
        onFocus={() => {
          setOpen(true);
          onInputFocus?.();
        }}
        onBlur={() => {
          setOpen(false);
          setActive(-1);
          generation.current++;
          setLoading(false);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            setOpen(false);
            setActive(-1);
          } else if (event.key === "ArrowDown" && matches.length) {
            event.preventDefault();
            setOpen(true);
            setActive((index) => (index + 1) % matches.length);
          } else if (event.key === "ArrowUp" && matches.length) {
            event.preventDefault();
            setOpen(true);
            setActive((index) => (index <= 0 ? matches.length - 1 : index - 1));
          } else if (event.key === "Enter" && show && matches.length) {
            event.preventDefault();
            choose(matches[active >= 0 ? active : 0]!);
          } else if (event.key === "Enter" && !selected) event.preventDefault();
        }}
      />
      {selected && diagnostics && (
        <p id={id + "-selection"} className="flex items-center gap-1 text-xs text-teal">
          <MapPin className="size-3.5" aria-hidden /> Selected: {selected.label}
        </p>
      )}
      {show && (
        <div className="absolute z-30 w-full rounded-lg border bg-card p-1.5 shadow-lg">
          <ul
            id={id + "-list"}
            role="listbox"
            aria-label={label + " suggestions"}
            className="max-h-64 overflow-y-auto"
          >
            {matches.map((place, index) => (
              <li key={place.id} role="presentation">
                <button
                  type="button"
                  role="option"
                  id={id + "-option-" + index}
                  aria-selected={active === index}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => choose(place)}
                  className={
                    "block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted " +
                    (active === index ? "bg-muted" : "")
                  }
                >
                  <span className="block font-semibold">{place.name}</span>
                  <span className="block text-xs text-muted-foreground">
                    {diagnostics?<>{place.label !== place.name ? place.label + " · " : ""}
                    {place.kind}
                    {place.iata ? " · " + place.iata : ""}
                    {place.country ? " · " + place.country : ""}</>:compactLocationDetails(place)}
                    {optionNote?.(place) ? " · " + optionNote(place) : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {fallbackSearch && !forward && !loading && !awaitingResponse && query.length >= 3 && (
            <button type="button" className="px-3 py-2 text-xs font-semibold text-primary underline"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { setEarly(null); setResponse(null); setForward(true); setActive(-1); }}>
              {diagnostics?"Search full address or name":"More results"}
            </button>
          )}
          {(error || loading || awaitingResponse || matches.length === 0) && (
            <p role="status" className="px-2 py-1 text-xs text-muted-foreground">
              {!diagnostics?(error?
                error.code==="rate_limited"?"Please try again shortly.":
                error.providerCode==="q_too_short"?"Keep typing…":"Location search unavailable. Try again.":
                loading||awaitingResponse?"Searching…":
                matches.length?"":query.length<=TRANSFERISE_AUTOCOMPLETE_MIN?"Keep typing…":"No matching locations found."
              ):error
                ? error.code === "authentication_required"
                  ? "Preview session expired. Sign in again."
                  : error.code === "rate_limited"
                    ? "Location search limit reached. Pause before trying again."
                    : error.providerCode === "q_too_short"
                      ? "Keep typing. Transferise needs a longer search."
                      : "Provider location search is temporarily unavailable."
                : loading || awaitingResponse
                  ? `Searching ${providerLabel} locations…`
                  : matches.length
                    ? "Select a matching location."
                    : minCharacters === 1 && query.length === 1
                      ? "Keep typing to search more provider locations."
                      : query.length < minCharacters
                        ? `Type at least ${minCharacters} characters to search ${providerLabel}.`
                        : query.length === TRANSFERISE_AUTOCOMPLETE_MIN
                          ? "No suggestions yet. Keep typing the location name."
                          : `No matching locations returned by ${providerLabel}.`}
              {error && diagnostics && (
                <span className="block">
                  Diagnostic: <code>{error.code}</code>
                  {error.httpStatus != null ? ` · HTTP ${error.httpStatus}` : ""}
                  {error.providerCode ? ` · ${error.providerCode}` : ""}
                </span>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
