# Stage 4 — global selections and legacy provider identity

A third explicit switch ARF_GLOBAL_LOCATION_QUOTES_ENABLED controls whether
global selections may submit. All three global switches default off. A committed
search restores the independent ID on the server (immutable airport catalogue
or exact Geoapify ID returned by original query, mode and soft country bias).
No client coordinate, supplier reference or approximate result is accepted by
this resolver. A changed geocoder result fails closed.

The browser then uses existing supplier location search to find candidates,
with at most two lookup terms per selected place. Match only explicit same
country, compatible type, exact airport IATA when both provided or exact name.
Hotels and stations also require the city explicitly in supplier name/label.
Ambiguous IDs, missing country, addresses, generic POIs and unsupported areas
are not auto-mapped. Existing legacy selections remain available unchanged.
An airport reference point is not a terminal; user confirms time zone when
unknown. No change to existing quote endpoint validation, supplier link
verification or gates. Providers without both matched refs remain unsupported.

Limitations: conservative matching will miss real aliases; no curated aliases
or inferred country/coordinates. Browser-side mapping is for legacy provider
selection only; future coordinate suppliers MUST independently re-resolve both
IDs on the server and verify timezone/precision before any credentialed quote.
No live quote calls added or enabled by this PR. Before release, test actual
Antalya hotel and Geneva ski routes and privacy disclosures. Search URL retains
the existing query-text convention; review address exposure before activation.
