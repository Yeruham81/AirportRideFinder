import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { LiveSearchForm } from "@/components/live/LiveSearchForm";
import { LiveResults } from "@/components/live/LiveResults";
import { livePassengerCount, type LiveLocation, type LiveSearchResponse } from "@/domain/live";
import { trackTransferEvent } from "@/lib/analytics";
import {
  getLiveSearchAvailability,
  searchLiveTransferise,
} from "@/search/live-transferise.functions";
import { commitGlobalSearch, isPrivateSearch, isGlobalSelectionId, peekGlobalSearch, takeGlobalSearch, comparisonInput } from "@/search/global-search-intent";
import { consumeResultsScroll,cancelResultsScroll } from "@/search/results-scroll";
import { mergeGlobalComparison } from "@/search/merge-global-comparison";
import type { GlobalComparisonResult } from "@/search/global-comparison.types";
import { resolveMappedSelection } from "@/search/global-selection";
import {
  buildLiveRequest,
  liveSearchKey,
  parseLiveSearchParams,
  type LiveSearchParams,
} from "@/search/live-validation";
import { buildLiveViewModel, parseLiveFilters } from "@/search/live-view-model";

export const Route = createFileRoute("/search")({
  validateSearch: (raw: Record<string, unknown>): LiveSearchParams => parseLiveSearchParams(raw),
  loader: async () => getLiveSearchAvailability(),
  head: () => ({
    meta: [
      { title: "Compare airport transfer offers — AirportRideFinder" },
      {
        name: "description",
        content:
          "Search live airport transfer prices and continue to your chosen provider to book.",
      },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: SearchPage,
});
type SearchState =
  | { kind: "idle" | "loading" }
  | { kind: "error"; message: string; searchKey:string }
  | { kind: "ok"; response: LiveSearchResponse; searchKey:string };

function SearchPage() {
  const availability = Route.useLoaderData();
  const params = Route.useSearch();
  const navigate = Route.useNavigate();
  const key = liveSearchKey(params);
  const providerKey = availability.providers.join(",");
  const generation = useRef(0);
  const [state, setState] = useState<SearchState>({ kind: "idle" });
  const [selected, setSelected] = useState<{ from: LiveLocation; to: LiveLocation } | null>(null);
  const [dirty, setDirty] = useState(false);
  const [committed,setCommitted]=useState<LiveSearchParams|null>(null);
  const privateRoute=isPrivateSearch(params.r);
  const formParams=privateRoute?(peekGlobalSearch(params.r)??(committed?.r===params.r?committed:null)??{}):params;
  useEffect(() => {
    const request = ++generation.current;
    let active = true;
    setDirty(false);
    setSelected(null);
    if (!availability.enabled) {
      setState({ kind: "idle" });
      return;
    }
    setState({ kind: "loading" });
    let measured = false;
    void (async () => {
      // Defer the one-shot claim until the effect survives initial cleanup.
      await Promise.resolve();
      if(!active||request!==generation.current)return;
      const searchParams=privateRoute?takeGlobalSearch(params.r):params;
      setCommitted(privateRoute?searchParams:null);
      if(!searchParams||(!privateRoute&&(isGlobalSelectionId(params.from)||isGlobalSelectionId(params.to)))){
        setState({kind:"error",message:"Please start a new search.",searchKey:key});return;
      }
      if(!searchParams.from||!searchParams.to){setState({kind:"idle"});return;}
      // Load the quote engine only for committed searches, in parallel with
      // location revalidation.
      const [from, to, { getLiveAdapters }, { searchLiveTransfers }] = await Promise.all([
        resolveMappedSelection(searchParams.from, searchParams.fromq, availability.providers, availability.globalLocationQuotes === true, searchParams.frommode, searchParams.frombias),
        resolveMappedSelection(searchParams.to, searchParams.toq, availability.providers, availability.globalLocationQuotes === true, searchParams.tomode, searchParams.tobias),
        import("@/providers/live-registry"),
        import("@/search/live-orchestrator"),
      ]);
      if (!active || request !== generation.current) return;
      if (!from || !to) {
        setState({
          kind: "error",
          searchKey:key,
          message: "Choose pickup and destination again from the location suggestions.",
        });
        return;
      }
      const built = buildLiveRequest(searchParams, from, to);
      if (built.kind !== "ok") {
        setState({ kind: "error", message: built.message, searchKey:key });
        return;
      }
      // Only reuse the timezone for the exact successfully validated pickup.
      // The comparison gateway independently rechecks its server coordinates.
      setSelected({from:{...from,timeZone:built.request.timeZone},to});
      measured = trackTransferEvent({ name: "transfer_search", data: {
        passengers: livePassengerCount(built.request),
        bags: built.request.luggage,
        currency: built.request.currency,
      } });
      const globalInput=privateRoute?comparisonInput(built.request):null;
      const comparisonPromise:Promise<GlobalComparisonResult|null>=globalInput&&(availability.intuiComparison||availability.getTransferStartingPrices)
        ?import("@/search/global-comparison.functions").then(({searchGlobalComparison})=>{
          if(!active||request!==generation.current)return null;
          return searchGlobalComparison({data:globalInput});
        }).catch(()=>({
          intui:{status:availability.intuiComparison?"error":"disabled",offers:[]},
          gettransfer:{status:availability.getTransferStartingPrices?"error":"disabled",offers:[]},
        }))
        :Promise.resolve(null);
      const [legacy,comparison]=await Promise.all([searchLiveTransfers(
        built.request,
        getLiveAdapters(availability.providers, {
          transferise: (data) => searchLiveTransferise({ data }),
        }),
      ),comparisonPromise]);
      const response=mergeGlobalComparison(legacy,comparison);
      if (active && request === generation.current) {
        setState({ kind: "ok", response, searchKey:key });
        if (measured) {
          const gt=response.startingPrices;
          const failed = response.results.filter(r => r.status === "error" || r.status === "timeout").length+Number(gt?.status==="error"||gt?.status==="timeout"||gt?.status==="rate_limited");
          const offers = response.results.flatMap(r => r.offers).filter(o => o.price.currency === response.request.currency).length;
          trackTransferEvent({
            name: offers > 0 || (gt?.offers.length??0)>0 ? "transfer_results" : failed > 0 ? "transfer_search_error" : "transfer_no_results",
            data: { offer_count: offers, provider_count: response.results.length+Number(!!gt), failed_provider_count: failed },
          });
        }
      }
    })().catch(() => {
      if (active && request === generation.current) {
        setState({
          kind: "error",
          searchKey:key,
          message: "Unable to complete your search. Try again.",
        });
        if (measured) trackTransferEvent({ name: "transfer_search_error", data: {
          offer_count: 0, provider_count: 0, failed_provider_count: 0,
        } });
      }
    });
    return () => {
      active = false;
    };
    // Only a committed route/party/date/currency search re-fetches. Filters stay local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, availability.enabled, providerKey, availability.globalLocationQuotes]);
  useEffect(()=>{
    if(dirty||(state.kind!=="ok"&&state.kind!=="error")||state.searchKey!==key)return;
    const target=document.getElementById(state.kind==="ok"?"live-results-top":"live-search-error");
    if(!target||!consumeResultsScroll(params.r))return;
    target.querySelector("h1")?.focus({preventScroll:true});
    target.scrollIntoView?.({block:"start",behavior:window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches?"instant":"smooth"});
  },[state,dirty,key,params.r]);
  const filters = parseLiveFilters(params);
  const filterKey = JSON.stringify(filters);
  const vm = useMemo(
    () => (state.kind === "ok" ? buildLiveViewModel(state.response, filters) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, filterKey],
  );
  const update = (patch: Partial<LiveSearchParams>) => {
    if (vm) {
      const next = parseLiveFilters({ ...params, ...patch });
      const changed = [
        next.category !== filters.category ? "category" : null,
        next.provider !== filters.provider ? "provider" : null,
        next.min !== filters.min || next.max !== filters.max ? "price" : null,
        next.minPassengers !== filters.minPassengers ? "passengers" : null,
        next.minBags !== filters.minBags ? "bags" : null,
        next.sort !== filters.sort ? "sort" : null,
      ].filter((value): value is "category" | "provider" | "price" | "passengers" | "bags" | "sort" => value !== null);
      if (changed.length) trackTransferEvent({ name: "filter_used", data: {
        filter_type: changed.length === 1 ? changed[0]! : "multiple",
      } });
    }
    void navigate({ search: (old) => ({ ...old, ...patch }), replace: true, resetScroll: false });
  };
  const refresh = () => {
    trackTransferEvent({ name: "refresh_prices" });
    if(privateRoute&&committed&&committed.r===params.r){
      void navigate({search:commitGlobalSearch(committed),replace:true,resetScroll:false});
    }else if(!privateRoute&&!isGlobalSelectionId(params.from)&&!isGlobalSelectionId(params.to))update({r:crypto.randomUUID()});
  };
  return (
    <>
      <div className="border-b bg-secondary/50">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
          <LiveSearchForm
            key={key}
            availability={availability}
            initial={formParams}
            selected={selected}
            onEditing={() => {
              generation.current++;
              cancelResultsScroll(params.r);
              setDirty(true);
            }}
          />
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6">
        {dirty ? (
          <p role="status" className="rounded-xl border bg-card p-5 text-sm">
            Search again to update offers.
          </p>
        ) : state.kind === "loading" ? (
          <div aria-busy="true" className="space-y-4">
            <p role="status" className="text-sm text-muted-foreground">
              Finding offers…
            </p>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : state.kind === "error" ? (
          <div id="live-search-error" role="alert" className="scroll-mt-24 rounded-xl border bg-card p-6">
            <h1 tabIndex={-1} className="font-display text-xl font-bold">Search unavailable</h1>
            <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
            {(!privateRoute||committed?.r===params.r)&&!isGlobalSelectionId(params.from)&&!isGlobalSelectionId(params.to)&&<button
              type="button"
              onClick={refresh}
              className="mt-3 text-sm font-semibold text-primary underline"
            >
              Try again
            </button>}
          </div>
        ) : vm ? (
          <LiveResults vm={vm} onChange={update} onRefresh={refresh} />
        ) : (
          <div className="py-8 text-center">
            <h1 className="font-display text-2xl font-bold">Find your airport transfer</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Choose your pickup and destination, then search for available prices.
            </p>
          </div>
        )}
      </div>
    </>
  );
}
