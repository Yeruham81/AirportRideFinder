# GetTransfer starting prices and Travelpayouts

Operator supplied two public affiliate URLs for project 612294 (SubID arf_search).
GetTransfer and Intui approvals were reported by the operator. Intui URL is
recorded for later integration, not used in results yet.

GetTransfer starting prices are a distinct result type, outside verified offer
counts, booking resolver, capacity filters and live offer ranking. Explicit
min is preferred; valid book_now fallback is also labelled From. No inferred
capacity, final price or preserved itinerary. The separate section is not
affected by confirmed-offer filters. Check price uses the fixed partner link,
with consent-dependent GA4 provider_click. No generated or modified URL.

A separate user click requests prices only for a committed search with both
independent location IDs. No prefetch, automated collection, retries, price
cache or scheduled provider calls. Server independently resolves locations
and validates pickup timezone and lead time. Durable shared limits (3/min,
30/hour) are provisional operator safeguards, not partner-specified quotas.
No raw provider prices or supplier credentials in logs. Public opt-in
ARF_MANAGED_GETTRANSFER_STARTING_PRICES_ENABLED defaults false. Requires
global quote flags and production token, canonical origin/host checks and
durable budget bridge. These guards are not proof of visitor identity.

Before activation: confirm hybrid direct-token/Travelpayouts attribution and
any provider-specific review requirements, verify affiliate redirect without
booking/payment, validate category semantics/currency and real user-requested
routes, check privacy disclosures and UI. No supplier live call or affiliate
click is executed by CI. No Intui quote integration in this change.
