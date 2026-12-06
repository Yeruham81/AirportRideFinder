# Stage 5 — GetTransfer coordinate diagnostic, not a bookable adapter

The independent location resolver is now shared by the existing global RPC and
the authenticated GetTransfer diagnostic. Coordinates come only from the
server's exact resolved records, never browser input. Airport pickup timezone
requires one explicit same-country, exact-name airport match within 5 km;
otherwise diagnostic is unsupported. City centroids and airport reference
points are diagnostic only, not verified pickup addresses. Valid dates use
unambiguous local time with explicit UTC offset and >=6h lead time. Child-seat
and ski requests are excluded. Ordinary luggage is NOT verified by route_info.

The authenticated diagnostic RPC uses the existing signed preview session and
durable preview search budget, managed canonical origin and host, and a separate
off-by-default ARF_MANAGED_GETTRANSFER_DIAGNOSTIC_ENABLED flag plus existing
GETTRANSFER_PRODUCTION_PREVIEW_ENABLED and global geocoder flags. It does not
enable any public adapter; no UI calls the new RPC yet. The existing fixed-route
private preview can be enabled under the same managed opt-in. No POST to supplier,
no transfer creation, no booking or payment. Response cap 256 KB and timeout
now cover body consumption. No raw indicative amounts or links in new diagnostic.

Only documented immediate book_now prices for known categories are returned,
explicitly non-actionable with no booking URL and unverified luggage.
No invented deep links. Public activation remains blocked pending direct
partner confirmation of tracked route/vehicle click-out, baggage/capacity
semantics, pricing/fees and expiry. Official API documentation:
https://support.travelpayouts.com/hc/en-us/articles/360016375920-GetTransfer-API
