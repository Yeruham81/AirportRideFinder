# AirportRideFinder

Independent airport-transfer comparison with live provider quotes and tracked
referrals. Travellers book and pay on the provider's own website. All development
changes are made through GitHub; publishing uses the existing Lovable hosting.

## Public production rollout

`/` and `/search` use the real-data registry, not the legacy demonstration
adapters. Public search is off by default. Enable this **in the application
hosting secrets/environment**, after reviewing and deploying the rollout:

```text
PUBLIC_TRANSFER_SEARCH_ENABLED=true
TRANSFERISE_PRODUCTION_API_KEY=<existing rotated live key>
```

The existing Transferise secret is reused; do not paste it into chat, source
control or `VITE_*`. `TRANSFERISE_PUBLIC_ENABLED=false` or
`ALPS2ALPS_PUBLIC_ENABLED=false` independently disables a supplier. These flags
are separate from all private preview/sandbox flags.

| Provider | Public search and referral | Integration |
| --- | --- | --- |
| Transferise | Ready with the live key | Server-side places/quote GETs; exact `ref=p4` returned URL; traveller chooses the vehicle on Transferise |
| Alps2Alps | Ready; no API secret | Keyless visitor-browser catalog/places/quote GETs; exact returned `pc=AIRPORTRIDEFINDER` vehicle URL |
| GetTransfer | Private diagnostics | Production route prices exist; public booking/referral tracking is not yet implemented |
| Intui.travel | Private diagnostics | Live price parsing exists; tracked booking links still need integration/verification |

Only approved active providers participate. An empty or failed provider never
produces invented fallback prices. One supplier's failure preserves other
successful results. Prices/currency and supplier booking URLs stay unchanged.
No booking/payment APIs or customer contact-data collection are implemented.

### Search and comparison

- Suggestions begin while typing, using actual supplier records. Short prefixes
  can use the Alps route catalog; Transferise requires at least two characters.
  Exact unique country/type/name matches can share provider IDs. Hotels are never
  substituted for towns/resorts. Edited text clears the selection and prices.
- The URL retains selected IDs and lookup text, local pickup date/time/time zone,
  all adults/children/infants, seats, boosters, suitcases, ski bags and currency.
  Selected IDs are resolved again; Transferise verifies both against fresh places.
- Supported extras are sent in full. Unsupported seat/ski requirements exclude
  that provider rather than silently changing the trip. Transferise vehicles
  must have verified suitcase capacity for a positive suitcase request. Alps
  seasonal combined-bag validation remains unchanged.
- One shared view model drives sorting, provider/category/capacity/price filters,
  counts and category groups. Each group initially shows three rows. Filters do
  not re-query prices. Unknown capacities/terms are not invented.
- Every booking link uses the central resolver. Transferise links refresh locally
  after five minutes and Alps after 60 seconds; these are local refresh policies,
  not fare guarantees. Expired links require a manual new search.

### Public access protection

The public Transferise RPC requires the explicit launch flag, a live key and an
exact application Origin. It applies separate typing/quote budgets, counting the
three upstream GETs used by each quote. Inputs and bodies are bounded; failures
are sanitized and provider credentials never reach the browser. No private
preview session is minted or reused for public visitors.

Application counters are per process, not distributed across replicas. The
current Lovable-hosted app relies on the hosting WAF/rate protections as an
additional layer. Before moving to another host or scaling traffic, configure
shared provider pacing/WAF limits. Alps calls stay in the visitor browser and
retain the supplier's 20-requests/minute limiter plus 429 cooldown.

Hosting security reference: https://lovable.dev/security/
Provider references: https://transferise.com/developers/docs and
https://www.alps2alps.com/developers/public-api/

### Release verification

1. Keep the existing private previews and secrets intact. Set the public flag
   only for the approved release and retain it as a rollback switch.
2. Check Antalya Airport to Rixos Downtown Antalya Hotel and Istanbul Airport to
   Taksim for a future pickup, then follow Transferise without completing checkout.
   Check route, date/time, travellers, currency and `ref=p4` on the supplier site.
3. Check Geneva Airport to Chamonix in both directions, including all bags and
   party/seat counts. Follow a returned Alps vehicle URL and verify the details
   and partner code without booking or paying.
4. Confirm a provider with no route/quote or an outage leaves the other results
   usable; check filters, group expansion, changed inputs and expired links.
5. Check each partner console for click attribution. A quote/click test cannot
   establish a completed booking or commission payment.

The homepage is indexable only when public search is enabled. Search results
and private diagnostics remain noindex; the sitemap contains only the homepage.

## Development

```sh
bun install --frozen-lockfile
bunx vitest run
bun run build
bunx tsc --noEmit --project tsconfig.json
```

Existing preview documentation remains under `src/providers/`.
