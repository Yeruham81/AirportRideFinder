# Local airport catalogue — candidate stage 2

Source: OurAirports public-domain data, https://ourairports.com/data/ and
https://ourairports.com/help/data-dictionary.html. Pinned source commit
21987acd95a115b5eed0238bf2a7efc07dbfd767 (2026-12-05). No new data-provider account or paid request.
Source records are not guaranteed accurate or current.

Include active large, medium and small airports with IATA codes, plus
heliports and seaplane bases only when scheduled service is reported.
Exclude closed and uncoded locations. Preserve duplicate IATA codes
with stable numeric OurAirports record IDs, rather than guessing.
Rank exact IATA and name/city matches before soft country preference,
scheduled service and size. The data provides reference coordinates, not
terminal pickup coordinates or IANA time zones. Never invent those.
Use a separate authoritative timezone/terminal-resolution step before
coordinate supplier queries. Source airport ID is not a supplier ID.

The deterministic snapshot is committed as src/data/airport-catalog.json.
The verified snapshot contains 8,925 records in 237 countries and territories,
including 4,134 with scheduled service. The read-only audit regenerates the
snapshot from the pinned source and compares it byte-for-byte with the asset.
The temporary installation workflow has been removed.
No runtime downloads, client bundles, public RPCs or public UI are changed.
Future refreshes should be explicit reviewed snapshot updates (not live
builds against a moving branch). Display source attribution as good practice.
