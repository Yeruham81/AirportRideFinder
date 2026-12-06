# Global comparison rollout — gateway (stage 1)

No production flags or existing search behavior are changed by this PR.
New common POST gateway returns separate typed Intui quotes and GetTransfer
starting prices. Both independent flags must be explicitly enabled only after
review, UI integration and commercial acceptance. Intui uses existing GEO
request and strict single travelling array parser; metadata-only siblings are
allowed (Bangkok). Zero offers or any multiple priced groups (even if IATA
matches) produce no displayed offers, and no Travelpayouts link conversion.
Explicit airport conflicts are blocked. IG remains private experimental only.

Intui requires valid vehicle capacity, currency, price, and converted affiliate
URL; choose at most 10 distinct links per search, preserving category coverage.
Display lifetime 5 minutes, not a guarantee. GetTransfer remains From with
unverified capacity and its fixed approved partner link; no quote-specific
booking claim. No price caching, retries, prefetch or scheduled searches.
Use separate shared durable 3/minute, 30/hour Intui and GetTransfer limits.
Resolve locations server-side and verify actual pickup timezone.

Next stage: shared comparison page, local filter/sort, clear From distinction,
explicit one-shot user submission (never URL reload/prefetch/back navigation),
privacy-safe location state, mobile UI and end-to-end tests. Do not enable the
public flags until the complete flow and attribution/partner terms are verified.

## Stage 2 — committed search wiring
Global selections use an ephemeral browser-only, single pending intent; URL
contains only a random ID, no location text or coordinates. The intent is
consumed once (expires after two minutes). Reload, copied link and history
navigation do not query providers; visitor must submit again. Existing legacy
provider search URLs remain compatible. When both global identities resolve,
the same Search transfers action starts the guarded comparison gateway in
parallel with the established providers. Intui is merged into normal vehicle
rows with validated, expiring partner links. GetTransfer starting prices
appear automatically in a separate provisional section (stage 3 will fold
them into the category UI). No new public flags enabled. Only verified
vehicle quote counts enter offer_count, not starting prices.

## Stage 3 — unified category presentation
Keep GetTransfer starting prices a separate discriminated row type, never a
LiveOffer. Sort by displayed amount within each category, with at most three
rows before expansion. Distinguish counts at heading/category level, include
GetTransfer in provider/category filters, apply price bounds to displayed
amount only, and hide all starting prices under any explicit capacity filter.
Starting-price-only responses are valid, not an empty result. Fixed affiliate
link and explicit From/capacity/final-price labels remain unchanged. No extra
supplier calls when sorting or filtering. Feature flags stay off.

## Stage 4 — acceptance regression
Mocked upstream HTTP integration exercises the real server route validation,
Intui parsing, normalization, exact candidate matching, partner conversion,
and GetTransfer production parsing. Paris multiple priced groups (4/4/48),
Geneva location-only and empty arrays emit no Intui rows, no link conversion,
and do not remove GetTransfer results. Tests cover wrong airport, bad zone,
invalid date/extras, supplier rate limit, conversion failure and disabled flags.
Browser regression exercises all four providers in one committed search and
partial failure. Prefer independently resolved airport and geo results; preserve
legacy locations as labeled limited-provider fallback. No actual supplier API
calls or affiliate bookings in CI. Live manual acceptance and partner terms
remain a release prerequisite. No flags changed by this PR.
