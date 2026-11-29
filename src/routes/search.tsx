import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { LiveSearchForm } from "@/components/live/LiveSearchForm";
import { LiveResults } from "@/components/live/LiveResults";
import type { LiveLocation, LiveSearchResponse } from "@/domain/live";
import { getLiveAdapters } from "@/providers/live-registry";
import {
  getLiveSearchAvailability,
  searchLiveTransferise,
} from "@/search/live-transferise.functions";
import { resolveLiveSelection } from "@/search/live-locations";
import { searchLiveTransfers } from "@/search/live-orchestrator";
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
  | { kind: "error"; message: string }
  | { kind: "ok"; response: LiveSearchResponse };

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
  useEffect(() => {
    const request = ++generation.current;
    let active = true;
    setDirty(false);
    setSelected(null);
    if (!availability.enabled || !params.from || !params.to) {
      setState({ kind: "idle" });
      return;
    }
    setState({ kind: "loading" });
    void (async () => {
      const [from, to] = await Promise.all([
        resolveLiveSelection(params.from, params.fromq, availability.providers),
        resolveLiveSelection(params.to, params.toq, availability.providers),
      ]);
      if (!active || request !== generation.current) return;
      if (!from || !to) {
        setState({
          kind: "error",
          message: "Choose pickup and destination again from the location suggestions.",
        });
        return;
      }
      setSelected({ from, to });
      const built = buildLiveRequest(params, from, to);
      if (built.kind !== "ok") {
        setState({ kind: "error", message: built.message });
        return;
      }
      const response = await searchLiveTransfers(
        built.request,
        getLiveAdapters(availability.providers, {
          transferise: (data) => searchLiveTransferise({ data }),
        }),
      );
      if (active && request === generation.current) setState({ kind: "ok", response });
    })().catch(() => {
      if (active && request === generation.current)
        setState({
          kind: "error",
          message: "The search could not be completed. Please try again.",
        });
    });
    return () => {
      active = false;
    };
    // Only a committed route/party/date/currency search re-fetches. Filters stay local.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, availability.enabled, providerKey]);
  const filters = parseLiveFilters(params);
  const filterKey = JSON.stringify(filters);
  const vm = useMemo(
    () => (state.kind === "ok" ? buildLiveViewModel(state.response, filters) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state, filterKey],
  );
  const update = (patch: Partial<LiveSearchParams>) => {
    void navigate({ search: (old) => ({ ...old, ...patch }), replace: true, resetScroll: false });
  };
  const refresh = () => update({ r: crypto.randomUUID() });
  return (
    <>
      <div className="border-b bg-secondary/50">
        <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
          <LiveSearchForm
            key={key}
            availability={availability}
            initial={params}
            selected={selected}
            onEditing={() => {
              generation.current++;
              setDirty(true);
            }}
          />
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-4 py-7 sm:px-6">
        {dirty ? (
          <p role="status" className="rounded-xl border bg-card p-5 text-sm">
            Submit your updated search to retrieve matching prices.
          </p>
        ) : state.kind === "loading" ? (
          <div aria-busy="true" className="space-y-4">
            <p role="status" className="text-sm text-muted-foreground">
              Searching available providers…
            </p>
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-28 animate-pulse rounded-xl bg-muted" />
            ))}
          </div>
        ) : state.kind === "error" ? (
          <div role="alert" className="rounded-xl border bg-card p-6">
            <h1 className="font-display text-xl font-bold">Check your search</h1>
            <p className="mt-2 text-sm text-muted-foreground">{state.message}</p>
            <button
              type="button"
              onClick={refresh}
              className="mt-3 text-sm font-semibold text-primary underline"
            >
              Try again
            </button>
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
