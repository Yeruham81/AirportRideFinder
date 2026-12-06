# Global location foundation (not publicly activated)

Geoapify is the candidate independent geocoder after PR #40's global sample.
The new server-only module does not change public forms, availability, or supplier
integration. No public RPC is registered and no production key is required.

- Validated place ID, coordinates, country code, optional IANA time zone, explicit
  category and source attribution. Unknown types and broad areas remain distinct.
  A "point" is a provider-reported geometry, not an independently verified pickup point.
- Explicit autocomplete and forward-search modes; soft optional country bias only.
  No automatic fallback based on guesswork. Later UI must offer an explicit fallback.
- In-process cache: 256 bounded query entries, 15 minutes for nonempty results,
  one minute for empty results. Concurrent identical misses coalesce. No disk
  storage of query text, no raw request/response logs, no retries.
- Separate durable SQLite quota: 12 upstream requests per minute and 80 per hour
  across managed processes and restarts. The hourly fixed windows conservatively
  allow at most 2,000 requests in any 24-hour interval, assuming this key/project
  is used only here. Cache hits don't consume upstream quota. Public-facing
  request throttling and cross-provider cost budgets still need design before release.
- Future activation requires a NEW server-only GEOAPIFY_API_KEY and explicit
  ARF_GEOAPIFY_ENABLED=true, never VITE_* values. Do not enable yet.
- Before public UI: required Geoapify and underlying-data attribution, privacy
  notice update, a licensed airport catalogue with tested IATA matching, selected
  ID revalidation on the server, conservative supplier-ID matching, explicit
  timeout/fallback UI and browser race/debounce tests.
- Official docs: https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/
  and https://www.geoapify.com/address-autocomplete/
