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
