# Private global acceptance test

PR 47 plus the private Global supplier diagnostics panel on /intui-preview.
No new public supplier or public search opt-in is enabled by this change.
The client POST status and all private search handlers independently check
canonical origin/host, managed runtime, configuration, signed session and
appropriate durable quota. The private geocoding readiness no longer depends
on enabling public global UI. No automatic quote calls on page load, input
changes or status checks. A signed operator explicitly clicks a supplier test.

## Server-only settings (do not put secrets in source/chat)
Keep ARF_GLOBAL_LOCATION_UI_ENABLED=false,
ARF_GLOBAL_LOCATION_QUOTES_ENABLED=false and
ARF_MANAGED_GETTRANSFER_STARTING_PRICES_ENABLED=false.
For the private test only configure:
- ARF_GEOAPIFY_ENABLED=true and GEOAPIFY_API_KEY (rotate test key first).
- ARF_MANAGED_INTUI_DIAGNOSTIC_ENABLED=true, INTUI_PREVIEW_ENABLED=true,
  INTUI_LIVE_ENABLED=true, INTUI_API_KEY.
- INTUI_PREVIEW_ACCESS_PASSWORD (>=24 chars) and
  INTUI_PREVIEW_SESSION_SECRET (different, >=32 chars).
- For Intui link conversion, ARF_INTUI_TP_LINK_DIAGNOSTIC_ENABLED=true,
  TRAVELPAYOUTS_API_TOKEN and TRAVELPAYOUTS_MARKER. Project 612294 and
  sub_id arf_search are fixed. Use secure server settings, not VITE vars.
- Optional GetTransfer private test: ARF_MANAGED_GETTRANSFER_DIAGNOSTIC_ENABLED=true,
  GETTRANSFER_PRODUCTION_PREVIEW_ENABLED=true, GETTRANSFER_PRODUCTION_TOKEN.
- Existing managed private SQLite path and HMAC secret must be operational.

These settings require a reviewed deployment and operator approval. Do not
enable credentials on an untrusted preview host. The canonical host gate
precludes arbitrary Hostinger staging domains. Confirm private no-store
delivery and provider permission before requesting real quotes.

## Acceptance procedure
Use the panel at https://www.airportridefinder.com/intui-preview after a
reviewed deployment. Unlock, choose actual desired pickup/destination from
suggestions, date/time >=6h future (5-minute increments), adult count, bags,
EUR/USD. Test each supplier explicitly. Follow the provider link manually
only to inspect the landing page, never place a booking to test commissions.
GetTransfer tests must be real operator-initiated searches, never scheduled
price collection. Do not cache prices.

Suggested manual cases (not automated): LHR to central London, AYT to Rixos
Downtown Antalya, GVA to Chamonix (ordinary bags), BKK to Bangkok hotel,
JFK to Manhattan, CDG to Paris hotel. Record identity, currency, counts,
elapsed time, and whether converted Intui links preserve itinerary and
vehicle, without raw secrets or personal trip details in logs.
Negative cases: identical locations, unsupported currency/extra, unavailable
timezone, no quotes, invalid/expired session, quota exhaustion, failed
conversion. Confirm no raw/untracked order links enter public results.
No link is a proof of actual commission payment. Confirm attribution with
Travelpayouts reporting and provider-specific production approval.

Before public activation, still implement Intui public adapter/quote
presentation and integrate GetTransfer starting prices into the main user
search (after explicit review). Verify canonical/legacy search regressions
and privacy requirements. Close obsolete cumulative PRs only after review.

## Shared unsupported diagnostic fix
Airport pickup timezone is now resolved via the documented Geoapify /v1/timezone
endpoint using trusted catalog coordinates, the existing key and durable geocode
quota. No name-based matching, guessed time zone, or relaxed location precision.
Explicit preflight error codes distinguish timezone, precision, same location,
party/extras/currency and date/time validation. No supplier calls on failure.
https://apidocs.geoapify.com/docs/timezone/


## Destination precision and ranking follow-up
Private destination lookup uses the selected pickup country as a soft
Geoapify ranking bias and stable local preference. It does not use a
country filter. Original lookup context is retained for re-resolution.
Recognized named POI categories and street/suburb/district references
are permitted for diagnostic price lookup; area references explicitly
warn that their coordinates are not a confirmed address. Broad
administrative results and unknown precision remain unsupported and
are omitted from private suggestions. Exact live Trafalgar Square
result classification was not captured; verify after deploying.
No public flags changed, no production price calls during CI.

## Booking link rejection diagnostic
A live GEO London check returned 62 normalized quotes but zero accepted links.
Private preview now reports aggregate rejection reasons for the documented
intuiUrlOrderSingle field. No raw URL, hostname from unknown domains, token,
response payload, or identifier is returned. Existing URL restrictions remain.
This distinguishes absent fields from invalid URLs, blocked hosts/schemes,
credential echoes and original-row mismatch. Real cause requires a new manual
search after deployment. No new environment settings or public activation.

## Intui order-link field casing correction
Live test: 62 normalized quotes, 62 missing fields. The Travelpayouts
field table documents intuiUrlOrderSingle, while the linked official
AR/IG/GEO sample responses use IntuiUrlOrderSingle inside info:
https://docs.google.com/document/d/1N7qsea2vmqdzQonyZyJcv8zTbPkVCiLFII4-dWw_sNw/edit
Accept these two exact aliases on the matched row, reject conflicting
values, retain HTTPS/host/credential restrictions. Official sample also
shows a literal space in a query value; encode query spaces as %20 only,
without rewriting the path, parameters or their order. No raw URL is
exposed. The Travelpayouts partner-link API schema was checked against
https://support.travelpayouts.com/hc/en-us/articles/25289759198226-API-for-Travelpayouts-partner-links
Live link presence and conversion remain to be verified after deployment.

## Bangkok response follow-up
Live BKK test reported malformed_response; London and Antalya worked.
Actual BKK body was not retained. The official GEO sample contains a
LocationInfo-only group alongside a group with travelling. Accept that
exact shape only when there is exactly one travelling array, and keep
rejecting ambiguous priced groups. Transport now reads bounded UTF-8
streams with the existing 1 MB cap and reports finite safe error reasons
in the private diagnostic. No raw response, keys, IDs or URLs are returned.
Official sample: https://docs.google.com/document/d/1N7qsea2vmqdzQonyZyJcv8zTbPkVCiLFII4-dWw_sNw/edit
Verify BKK after deployment; no public activation or live provider calls.

## Bangkok invalid_response_group follow-up
PR #52 narrowed the live error to invalid_response_group. The exact wire
shape is still unknown. Rather than relax route validation speculatively,
private preview now reports a bounded structural summary (types, counts,
known-field presence and numeric-index object indicator). No raw field
names, values, locations, identifiers, credentials or URLs are exposed.
Parsing behaviour and existing security gates are unchanged. Use the
summary from the next explicit Bangkok search to choose a precise fix.

## Bangkok observed envelope correction
The private live shape summary on 2026-12-06 showed three object groups:
two with LocationInfo and one extra field (no travelling), one with
LocationInfo, one extra field and a 24-row travelling array. Permit
location-metadata siblings with extra fields, which are ignored entirely.
Continue rejecting nonobject groups, missing LocationInfo on siblings,
nonarray travelling, nested travelling under LocationInfo, and multiple
top-level travelling arrays. Preserve original row positions and link
validation. The fixture is synthetic and mirrors only observed structure;
24 raw rows does not establish eligible quote count or attribution.

## Location-only GEO response
Live diagnostic returned three LocationInfo-only groups with no travelling
arrays or additional group fields. Treat this specific nonempty status-ok
shape as no quotes returned, not a provider failure or a guarantee of
unavailable inventory. Keep missing/empty wrappers, unknown extra fields
without a travelling array, malformed groups and ambiguous arrays rejected.
Do not retry automatically, fabricate offers or widen the route. The
private preview explicitly says no vehicle quotes were returned.
Documentation: https://support.travelpayouts.com/hc/en-us/articles/360016804119-intui-travel-API

## Paris multiple travelling arrays
Observed live shape had 4, 4 and 48 rows across three priced groups. The
actual station identifiers and areas were not exposed. Resolve the chosen
airport IATA independently from the server catalogue. For a multi-array
GEO reply select only when one priced group explicitly has StationType AIR
and an exact StationCode match, and every other priced group explicitly
identifies a different airport or non-air station. Multiple matching or
unknown stations remain ambiguous; no count/price/centroid heuristics or
merging. The same selected body feeds normalization and booking candidates.
Private diagnostics include only station type, airport match classification,
rounded area-center distance (not evidence of zone membership), and on
success the selected group ordinal and raw count. Exact destination and
commission remain unverified. Tests use synthetic CDG/ORY/BVA fixtures,
not actual live group assignments. Live Paris retest required.
Source: https://support.travelpayouts.com/hc/en-us/articles/360016804119-intui-travel-API

## Paris follow-up: explicit IG experiment
GEO response has two groups matching CDG (4 rows each, area center 1.1 km
from selected destination) and a third group with unknown station identity
(48 rows, rounded center distance 0 km). None is uniquely verified by the
existing multi-group rule; do not select the nearest or largest group.
Geneva location-only response now correctly shows no returned quotes.
Add an explicit private IG test alongside GEO. Official documentation
specifies IATA plus destination coordinates in gpsLatR/gpsLngR for IG;
bookingType 2 indicates outbound from the hub, and arrivalDateTime is
flight arrival time, not necessarily car pickup. Derive IATA from resolved
catalogue airport, preserve internal validated GEO route, send one request
per authorized button press. Never auto retry or switch public mode. Require
the selected priced response group to explicitly match the airport for IG;
multiple same-airport groups remain ambiguous. No live result yet.
Source: https://support.travelpayouts.com/hc/en-us/articles/360016804119-intui-travel-API
