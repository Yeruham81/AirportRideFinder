# Stage 6 — Intui global diagnostic and Travelpayouts conversion

Official references:
https://support.travelpayouts.com/hc/en-us/articles/360016804119-intui-travel-API
https://support.travelpayouts.com/hc/en-us/articles/25289759198226-API-for-Travelpayouts-partner-links

Exact independently resolved GEO selections and verified pickup timezone.
Initial conservative scope: adults only, ordinary bags, EUR/USD, 5-minute
increments, at least 6h lead (local safeguard), no unsupported extras or
automatic time rounding. The existing normalizer enforces private road
vehicle class, price/currency, seats and luggage. No fee inclusion assumption.

The documented info.intuiUrlOrderSingle link is valid 24h, not a guarantee
of price validity. An opt-in server-only observer extracts links exclusively
from the exact normalized row. Only HTTPS Intui hosts accepted. Legacy
preview result is unchanged and no raw URLs go to a public client.
Authenticated managed diagnostic uses existing signed cookie, durable preview
budget, canonical origin and host. Both new feature flags default false.
When link conversion is explicitly enabled, one bounded batch of at most
10 unique cheapest eligible order URLs is passed to Travelpayouts Links API
using project 612294, account marker, server token, arf_search.
Validate response project/marker/exact original URL and allowed Intui short
link hosts. No raw URL fallback or invented partner IDs. No click/booking
is performed. Conversion counts and tracked URLs available only to signed
diagnostic session. Fixed supplied homepage link remains stored separately.

Before public integration: configure existing account token/marker as server
secrets, verify actual API URL shape and TP response, preserved itinerary,
attribution, date/price/capacity/fees; test live under authorization and
privacy review (no booking). Current RPC has no new UI caller; all public
adapters unchanged. No credential or supplier call in CI. A successful
conversion alone does not prove commission attribution.
