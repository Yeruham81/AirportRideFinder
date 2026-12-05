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

## Hostinger migration — stage 1 (no deployment)

The ordinary `bun run build` remains the Lovable/Cloudflare build unless
`NITRO_PRESET=node-server` is explicitly set. The explicit
Node target keeps the same app, server entry, routes and locked dependencies:

```sh
bun install --frozen-lockfile
bun run build:hostinger
bun run test:hostinger
bun run start
```

Use Node.js 24 as the runtime and Bun as the package manager if available in
hPanel. If custom scripts are not listed, use `bun run build` and set
`NITRO_PRESET=node-server` in the Hostinger environment. The custom command
`bun run build:hostinger` remains available for CLI use. Nitro initially builds `.output`, then the Hostinger build moves the complete
output to `hostinger-dist/`. Use the tracked root entry `hostinger-start.js` and leave
hPanel Output directory empty (None), so it deploys the application root. The runtime must honor the assigned
PORT; do not use Vite preview for production. Keep the existing Bun lockfile.
The GitHub Actions Node job builds the app and exercises SSR, CSS, routes,
robots/sitemap, disabled previews, 404 and runtime flag changes using HTTP
only. It has no provider keys and performs no real supplier calls.

Stage 2 uses a temporary Hostinger address and all provider/preview enable
flags OFF. Do not add live credentials, enable public search, change DNS,
merge or publish to Lovable as part of stage 1. Before activating providers,
verify proxy IP trust, shared rate limits, private-route and RPC access controls,
cache isolation, outbound IP/allowlisting and approved origins on the new host.
Do not place secrets in `VITE_*` or commit real environment files.

### Hostinger hPanel without Bun

Choose Other / npm / Node.js 24 in hPanel. The npm v3 lockfile is derived
from the existing Bun lock (same package versions, integrity hashes and
nested dependency layout); retain both locks and review their alignment
whenever dependencies change. CI verifies npm separately from Bun.

```sh
npm ci --include=dev
npm run build:hostinger
npm run test:hostinger
npm start
```

Use `NPM_CONFIG_INCLUDE=dev` during installation/build if the host sets
`NODE_ENV=production`; Vite and Nitro are build-time dev dependencies.
Do not omit optional platform packages, which include native build bindings.

### Hostinger entry-point compatibility

If hPanel previously reported `Output directory: none` and
`ERROR: Entry file not found` with `server/index.mjs`, deploy the root
application instead: Framework Other, npm, Node.js 24, build
`npm run build:hostinger`, Output directory None (empty), Entry file
`hostinger-start.js`. The tracked launcher imports the relocated Nitro server;
the public assets remain adjacent to its server directory. Do not
select `hostinger-dist/public` as the output or serve source files directly.
The smoke test runs this same launcher and checks SSR and static assets.

### Hostinger manual setup (standard build command)

Select Other / Bun / Node.js 24, `bun run build`, output directory None,
and entry file `hostinger-start.js`. Set the non-secret environment variable
`NITRO_PRESET=node-server` for both build and runtime. Without that variable,
the standard build deliberately keeps the original Lovable target. CI exercises
the exact standard command with the variable for both Bun and npm, while the
ordinary CI job verifies that the default output is not relocated.

### Stage 3a — managed staging isolation

The tracked Node launcher marks the runtime before Nitro is imported. All public
and private provider functions fail closed even if their feature flags or secrets
are accidentally enabled. This is an intentional temporary code-level gate, not
a configurable readiness assertion. Lovable behavior is unchanged.

Managed application responses carry X-Robots-Tag, no-store/private, nosniff,
frame denial and referrer-policy headers. The Node artifact also has a restrictive
robots.txt; a host-level override must be corrected in hPanel or verified before
cutover. Robots rules are not access control. Do not transfer provider keys yet.

Next: verify Hostinger ingress IP handling and spoof resistance, choose durable
shared budgets appropriate to the actual worker/storage topology, cover private
preview RPCs, and review npm advisory findings. No provider activation until then.

### Stage 3a — build and post-deployment verification

The managed build temporarily writes the staging robots policy before Nitro
builds its asset manifest and restores the original source in a finally block.
The packaging script verifies the resulting file without altering its bytes.
The local smoke test logs each path, response status and body length and checks
the staging security headers. The normal Lovable build keeps its original
robots policy.

External verification is a separate post-deployment step. After a successful
Hostinger redeploy, trigger Verify temporary Hostinger deployment manually
(or add the verify-hostinger-staging label to the migration PR while the
workflow exists only on this branch). Remove the label before reusing it.
Do not run the external verification against an older deployment.

### LiteSpeed startup compatibility

Hostinger's lsnode.js loads the selected application entry with synchronous
require(). The entry and its static dependency graph must not contain
top-level await. The entry uses an ordered synchronous side-effect import
to mark managed hosting before importing Nitro. Keep both tracked launcher
files in the deployed root. CI exercises direct CLI startup and CommonJS
require() startup against the same built server, including security headers
and fail-closed provider flags. The require test models the observed loader
contract, not the full LiteSpeed process manager; verify on hPanel after deploy.

### Stage 3b — client identity

Ingress diagnostics on two networks observed a loopback native peer and a single
X-Real-IP overwritten by Hostinger; X-Forwarded-For retained spoofed values and
CF-Connecting-IP was absent. Forced IPv4 matched the independent expected IP;
IPv6 connectivity was not verified. The temporary diagnostic has been retired
and returns 404 even with its old token. Remove ARF_IP_DIAGNOSTIC_TOKEN from hPanel.

The managed candidate policy accepts only a native loopback peer and a single
valid X-Real-IP. It rejects missing or invalid identities, never trusts forwarded
chains or request.ip, and requires ARF_CLIENT_ID_SECRET (32 random bytes in hex)
for HMAC identifiers. The code-level ingress verification gate remains false until
Hostinger confirms proxy overwrite and listener isolation. All managed provider
gates remain closed independently. Legacy Lovable uses its existing CF-Connecting-IP
contract, now validates and rejects absent/invalid identities, and retains its
existing SHA-256 budget hash only if the dedicated HMAC secret is absent. Do not
merge or enable suppliers until the migration gates and durable limits are verified.

### Stage 3c.1 — durable budget storage candidate

Node 24's built-in SQLite is evaluated without adding npm dependencies. The
candidate is intentionally not connected to the application runtime or provider
handlers. It uses an owner-only directory outside web/release roots, one local
database, rollback journaling, bounded rows, a short lock wait and atomic
all-or-nothing global/individual budget reservations. It stores only opaque
digest keys and counts/expiry, never raw IPs or session tokens. An unavailable
store must deny requests; never fall back to per-process memory on Hostinger.

CI runs four independent Node processes, verifies the shared quota and restart
persistence, tests expiry, independent preview budgets, malformed input, private
permissions and corrupt/symlink database rejection. For a host-side check run
`node scripts/test-managed-budget-store.mjs /absolute/private/directory` with
Node 24. The directory must already exist, be owned by the app user and mode
0700, be outside the release/public tree, and use a local filesystem with correct
SQLite locking. The script creates and removes an isolated test directory. A
passing test alone does not prove every production worker shares the same
physical filesystem. Confirm topology with Hostinger; if network/distributed
storage is involved, select a shared transactional database (e.g. MySQL) instead.
No new secret, database or provider activation is required for this code-only stage.

### Stage 3c.2/3c.3 — Hostinger verification and integration

Host-side testing succeeded with Node 24.22.3, SQLite, an ext-family
filesystem and private directory mode 0700. Four processes passed the
concurrency and persistence checks. Hostinger support confirmed the account
filesystem is shared between application processes, private storage outside
hbuilds/public_html persists, and direct public Node listener connections are
unsupported. Physical server placement is not guaranteed. X-Real-IP is the
CDN connecting address, possibly an upstream proxy, not authenticated identity.
The tested staging hostname is now approved for candidate budget-key resolution
only with a native loopback socket. Production host verification remains open.

The managed launcher installs a Node-only lazy SQLite bridge; public and all
private preview limits dispatch to it on managed hosting and deny on any
failure, never falling back to memory. Preview session identifiers are HMACed
before storage. Legacy hosting retains its existing in-memory limits.
Set ARF_BUDGET_DIRECTORY to the tested absolute private path and
ARF_CLIENT_ID_SECRET to a fresh 64-character random hex secret in hPanel only.
The database is lazily opened on actual budget use; provider isolation remains
unconditional. CI tests dispatch, bridge storage and existing staging smoke.
The next step must verify the deployed runtime integration with synthetic
requests and WAF/edge protection before suppliers are enabled.

### Stage 3c.4a — deployed runtime verification

An opt-in POST /__arf-budget-probe uses the same lazy SQLite runtime bridge
and database, with a fixed isolated synthetic global bucket (3 requests per
5 minutes). It cannot use or reset supplier quotas. Configure the independent
ARF_BUDGET_PROBE_TOKEN only for verification; unauthenticated requests or
wrong methods return 404. Authorized requests return 200 allowed, 429 limited,
or 503 unavailable plus a boolean indicating whether the actual request can
produce the managed client budget key. No addresses, digests or secrets are
returned. Remove the probe token after testing; remove the endpoint in the
following cleanup. Existing supplier gates remain closed. Built-server smoke
checks exercise authentication, concurrent requests, persistence across
restarts, and unavailable storage. External WAF/edge settings and production
hostname verification remain separate steps.

### Stage 3c.4b — Hostinger runtime validation and retirement

The operator confirmed the deployed probe allowed exactly three requests,
denied subsequent requests with HTTP 429, generated client keys, preserved
quotas across app restart, and reset after expiry. Both temporary HTTP probes
are now permanently retired (404 even with stale tokens). Remove
ARF_BUDGET_PROBE_TOKEN and ARF_IP_DIAGNOSTIC_TOKEN from hPanel; retain the
private database directory and client identity secret. The synthetic row is
removed on the next database open; real counters remain intact. The permanent
CI store/runtime tests retain concurrency, restart, expiry and failure checks,
and built-server checks verify retired endpoints and provider isolation.
Edge/WAF coverage and final production hostname checks remain deployment gates.

### Stage 3d.1 — critical dependency remediation

The read-only resolver confirmed cross-spawn 7.1.0 and shell-quote 1.11.0
eliminate both critical package findings (20 to 18 total in the candidate).
Full npm regeneration touched 111 entries, so only the two verified registry
records and matching Bun resolutions/overrides are committed, preserving all
other package records. CI checks frozen installs, installed versions, audit
regression and both managed/legacy builds. No supplier access or deployment
changes are included.

### Stage 3d.2 — targeted production transitive remediation

The isolated resolver and npm audit confirmed js-yaml 4.3.2, nanoid 3.3.18,
source-map-js 1.2.2 and seroval 1.6.11 remove the four targeted findings.
Candidate audit: 14 total (5 high, 9 moderate), 2 production (both high),
zero critical. Only the four registry-verified records and matching Bun
resolutions/overrides are committed; all other lock records are preserved.
CI verifies all six remediated versions after frozen installs and rejects
returning findings. Vite, Nitro, TanStack, Zod and seroval-plugins are unchanged.
Full builds, mocked APIs, type checks and managed smoke remain required.

### Stage 3d.3 — Vite security remediation

The isolated candidate jobs passed with Vite 8.1.6 and launch-editor 2.14.2
on Bun and npm, including mocked API tests, legacy build, managed Node build,
type checks and managed smoke. Candidate audit: 12 total (3 high, 9 moderate),
1 production (high), zero critical. Keep the existing Rolldown 1.2.1 override,
which passes this tested combination but remains outside Vite's declared
~1.1.5 dependency range. Nitro and TanStack remain unchanged. The permanent
lock update changes only the two package records and the root Vite declaration;
CI rechecks the exact committed files and all eight remediated findings.

### Stage 3d.4 — Zod 4 security migration

Both isolated candidate jobs passed with Zod 4.6.7, including basic validation
contracts, existing tests, both build targets, type checking and managed smoke.
No source migration was required by those tests. The permanent lock update
aligns the root and three TanStack copies into one Zod resolution, preserving
all unrelated package records. Candidate audit: 11 total (2 high, 9 moderate),
0 production, 0 critical. CI retains the input-boundary checks and now fails
on any production advisory. The permanent committed combination still requires
full CI verification. No provider activation or deployment changes.

### Stage 3d.5a — remaining high-severity development fixes

Both isolated candidate jobs passed with ws 8.23.0 and brace-expansion
1.1.21 / 5.0.12, preserving separate compatible major versions. Only three
lock records change; package.json and all other resolutions remain unchanged.
Candidate audit: 9 moderate, zero high/critical and zero production findings.
CI verifies actual consumer resolution and rejects high/critical regressions.
The committed locks require final CI verification before the next step.

### Stage 3d.5b — Vitest security update

Both isolated candidate jobs passed with Vitest and its seven internal
packages at 4.1.12. The published metadata also requires Vite as a peer
(existing Vite 8.1.6 satisfies it) and widens the optional WebdriverIO peer
range; WebdriverIO is not installed. All other metadata differences were
checked before writing candidate locks. Only eight package records plus the
root Vitest declaration change. Candidate audit: 7 moderate, no high/critical
or production findings. CI checks all eight versions and the two remediated
advisory entries. Permanent committed locks require full CI verification.

### Stage 3d.5c — final TypeScript ESLint remediation

Both isolated candidates passed with TypeScript ESLint 8.73.0, minimatch
11.0.10 and brace-expansion 5.0.12 (legacy ESLint retains minimatch 3.1.5
and brace-expansion 1.1.21). Each passed 277 tests in 37 files, both builds,
type checking and managed runtime smoke; lint diagnostics remained 1597 with
zero new diagnostics. Candidate npm audit: zero findings in all and production.
Permanent locks include only the ESLint family, new glob package and necessary
relocation of the existing brace/balanced-match records. Preserve previously
locked ignore and semver versions as in the tested Bun candidate; omit unrelated
npm resolver churn and optional WASM peer additions from Bun. The exact final
lock combination must pass regular CI. CI now rejects any reported advisory.

### Stage 4c — temporary supplier readiness diagnostic

Managed staging HTTPS POST /__arf-supplier-readiness requires an independent
64-character lowercase hex bearer token, all ten provider flags explicitly off,
and a durable preview-login budget. The report contains configuration booleans,
an IPv4 observation from api.ipify.org and unauthenticated HEAD status for fixed
supplier origins. No API credentials, booking/quote calls, response bodies or
redirects are sent/returned; the IP is only in the authorized no-store response.
HTTP response status proves connectivity to that origin, not API authorization
or a guaranteed stable/destination-specific egress IP. No supplier activation.
Remove token and retire route after validation. CI uses mock network only.

Hostinger staging TLS termination was observed in the private rejection log.
External HTTP with a forged HTTPS forwarding header redirected to HTTPS; HTTPS
with a forged HTTP header arrived as a single HTTPS forwarding header. Accept
that exact header on internal HTTP only from the native loopback socket and
only on the verified staging hostname, with all existing authentication and
budget checks intact. Revalidate this trust boundary if ingress changes.

Stage 4c staging validation completed: all ten activation flags explicitly off,
preview and budget secrets ready, private directory configured, all six
credential sets present (Transferise formats checked), successful IPv4
observation and HTTP responses from every fixed supplier origin (200/302).
The authenticated request consumed the durable preview-login budget. No API
credentials were transmitted, no price requests or bookings were made, and
provider authorization and destination-specific egress remain unverified.
The temporary readiness implementation and rejection logging are now removed;
the retired path returns 404 even with stale credentials. Delete
ARF_SUPPLIER_DIAGNOSTIC_TOKEN from hPanel and redeploy after CI succeeds.
Provider activation gates are unchanged. Revalidate proxy trust if ingress changes.

### Stage 4d.1 — controlled Transferise quote checks

Separate authenticated POST paths /__arf-quote-check/transferise-sandbox and
/__arf-quote-check/transferise-production on managed staging only. Require the
native loopback peer, verified staging host and HTTPS transport (exact forwarded
protocol for internal HTTP), independent 64-hex bearer token, all ten flags off,
matching provider key and durable global five-per-five-minute preview budget.
Fixed Antalya Airport -> Rixos Downtown route, two passengers, EUR, 14:00 local,
21 days ahead. The existing selected-quote clients revalidate IDs against live
places responses before quoting, and only allow GET places/quote. Production
requires explicit test=false. Return offer count, prices in minor units and
verified-link boolean, not URLs, raw data or credentials. No public/preview
activation, bookings, payments, redirects or automatic retries. CI uses mocked
network only. Retire these paths and remove temporary token after validation.

Stage 4d.1: Hostinger sandbox and production both returned four quotes (EUR
28, 30, 35, 45) for Antalya Airport -> Rixos Downtown on 2026-12-25,
14:00 local, two passengers, with a verified referral link in each mode.
Retire both Transferise probe paths; do not enable public or preview search.

### Stage 4d.2 — controlled Alps Public API verification
Reuse the existing independent temporary quote-check token and durable global
budget with the same verified staging proxy guard. Only POST
/__arf-quote-check/alps-public is active. Fixed Geneva Airport -> Chamonix,
21 days ahead at 14:00 local, two adults, two suitcases, no skis, EUR.
Existing public adapter performs seasonal discovery and a validated explicit
basket quote (maximum two unauthenticated GETs). Report only validated prices,
baggage mapping, referral counts and discount percentage; no URLs or bookings.
Server-side verification does not establish browser CORS behavior; verify that
separately before enabling public search. CI uses mocked responses only.

### Stage 4d.2 — cross-spawn advisory regression
The baseline audit reported GHSA-w3gc-668g-rf8f (CVSS 8.1, affected
>=7.0.0 <7.1.1); production audit remained zero. Both isolated npm and Bun
7.1.2 candidates passed 282 tests, managed build, type checks, smoke tests
and zero-advisory npm audits. The permanent update changes only the existing
cross-spawn override, its package records/integrity in both locks, and the
version assertion; retain other locked versions and omit unrelated resolver
churn. Remove candidate workflow; final regular CI must verify exact locks.

Stage 4d.2 runtime verification: three live EUR prices (247, 251.75, 294.50),
winter basket 0 normal suitcases / 2 combined bags, three verified vehicle
links, verified quote link and 5% partner discount for Geneva -> Chamonix,
2026-12-25 14:00, two passengers and two suitcases. Retire the public probe.
Browser CORS remains unverified in this runtime check.

### Stage 4d.3 — controlled Alps B2B sandbox verification
Only POST /__arf-quote-check/alps-sandbox is active; same independent bearer,
verified staging loopback/HTTPS guard, all ten flags off, durable budget.
The existing sandbox transport gets a token, vehicle catalog and creates one
SANDBOX transfer request with priced selections (not a booking or payment).
The explicit per-call sandbox enable option is local and never changes the
process environment or public/preview activation gates. Fixed Geneva ->
Chamonix, two adults, one-way, 21 days ahead 14:00 local. Report safe numeric
price/count information and matching pickup-time count, no provider IDs,
credentials, tokens, URLs or booking links. No retries; mocked CI only.

Stage 4d.3 runtime: Alps B2B sandbox returned three prices (EUR 257.40,
262.35, 306.90), vehicle catalog available, all three pickup times matched,
zero omitted and zero actionable offers. Retire the sandbox probe.

### Stage 4e.1 — controlled GetTransfer sandbox verification
Only POST /__arf-quote-check/gettransfer-sandbox is active. Same independent
bearer, verified staging loopback/HTTPS guard, all ten flags off and durable
quota. Fixed Heathrow -> Central London, two adults, USD, 21 days ahead at
14:00 local. One GET to the fixed sandbox route_info endpoint, using a sandbox
token distinct from the configured production token. Bounded response body
and deadline; no redirects, retries, booking requests or public activation.
Report validated immediate prices only, category counts and safe status;
indicative minima are never offers. CI is mocked. Production IP authorization
and quote behavior are separate subsequent tests.

Stage 4e.1 runtime: HTTP 200, provider success, 11 categories, 2 immediate
sandbox quotes (USD 48 and 95), 9 without an immediate price, zero actionable.
Retire the sandbox probe.

### Stage 4e.2 — controlled GetTransfer production verification
Only POST /__arf-quote-check/gettransfer-production is active; same private
bearer, verified staging ingress, all ten flags off, durable quota and distinct
production token. Same Heathrow -> Central London route, two adults, USD,
21 days ahead at 14:00 local. One bounded GET to production route_info, no
redirects, retries, bookings or public activation. Separate positive validated
book_now prices from indicative minima. Indicative-only is not a bookable
quote; no booking URL inferred. If HTTP 403, return safe content type category,
Cloudflare boolean and bounded ray identifier, not upstream body or secrets.
A successful response verifies the tested production access path, not a
permanent egress IP guarantee. CI mocked only.

Stage 4e.2 runtime: HTTP 200, provider success, 11 categories, one immediate
production price USD 114, 11 indicative prices USD 63–375, 10 categories
without immediate price, zero actionable. Tested production access works;
no guarantee of permanent IP stability or verified booking links. Retire probe.

### Stage 4e.3 — controlled Intui verification
Only POST /__arf-quote-check/intui active. Same private token, staging
loopback/HTTPS guard, ten flags off and durable quota. Fixed Heathrow ->
Central London, two adults, two bags, 21 days ahead 14:00 local, USD.
One bounded quote-only GetAvailCar POST, key in server-side body, no redirects
or bookings. Existing strict normalization unchanged. Return verified numeric
prices/counts or aggregate rejection diagnostics; no raw data, identifiers,
provider URLs, tracking claim or secrets. All offers non-actionable. The two
bags are a normalization capacity filter, not an extra API request parameter.

Stage 4e.3 runtime: Intui returned 56 eligible non-actionable prices (USD
106.44–469.07), nine omitted records, and trackingVerified=false for Heathrow
-> Central London, 2026-12-25 14:00, two adults/two-bag capacity filter.
All seven controlled supplier quote checks succeeded on managed staging.

### Stage 4 closure — retire temporary diagnostics
Remove the final Intui probe implementation and its temporary unit tests.
All ten historical diagnostic paths return a hard 404 (GET and POST), including
with stale test credentials in built-server smoke. External deployment check
verifies both HTTP methods and no-store/noindex headers. Remove the temporary
ARF_QUOTE_CHECK_TOKEN from hPanel before redeploying; also remove any remaining
ARF_IP_DIAGNOSTIC_TOKEN, ARF_BUDGET_PROBE_TOKEN or ARF_SUPPLIER_DIAGNOSTIC_TOKEN.
Keep the provider credentials, preview secrets, ARF_CLIENT_ID_SECRET and
ARF_BUDGET_DIRECTORY. All ten activation flags must remain false. Managed
provider isolation, noindex and private budget infrastructure remain unchanged.
Do not merge or cut over DNS on the basis of these quote checks alone.

Remaining rollout gates: stage 5 regression/browser/performance checks,
Alps browser CORS and supplier rate-limit/usage policy verification, edge/WAF
coverage, production ingress and IP trust validation, deployment/rollback,
SEO and monitoring. Transferise and Alps public referral URL validations do
not establish credited conversions. GetTransfer and Intui booking/referral
attribution remains unverified and these integrations stay non-actionable.

### Stage 5a — managed real-browser regression
Stage 4 cleanup CI and external HTTPS verification succeeded, including
GET/POST 404 on all ten retired diagnostic paths. Hostinger overrides
robots.txt; independent noindex header was verified, hPanel crawler settings
remain a gate. Add a dedicated Chromium job against the exact npm-locked
managed Node build. No app dependencies or supplier credentials added.
Use Node 24 CDP with runner-installed Chrome, block external page requests
before dispatch (Google Fonts CSS replaced locally; no real supplier calls).
Check four viewport widths (360/390/768/1440), homepage and direct search,
disabled forms under deliberately hostile flags, loaded JS/images,
no horizontal overflow, noindex, hydrated client navigation, all six
disabled previews, 404, uncaught JS errors and failed local resources.
This is a Chromium baseline, not cross-browser or real supplier browser
verification. Later stages cover enabled mocked searches, performance,
Alps CORS and production/edge safeguards. No deployment or activation.

### Stage 5b — enabled search integration regression (mocked)
Stage 5a Chromium CI passed all four viewport widths, hydrated navigation,
six disabled previews and 404, with no uncaught JS or external requests.
Extend the existing real route-tree/JSDOM tests with multiple quote rows,
three-row category expansion, actual price sorting, category and capacity
filters, invalid price ranges, reset, referral URL preservation, partial
supplier failure and explicit retry. Verify filters never re-request quotes.
Use a relative future pickup for the existing combined-provider test to
avoid calendar-dependent failures. All suppliers mocked, no production
source, dependencies, flags or deployment changed. Enabled results layout
in a real browser remains outside this JSDOM regression.

### Stage 5c — controlled performance baseline
Stage 5b passed all six CI jobs and 279 tests (37 files). Extend the existing
Chromium job with 12 repeatable measurements: three runs each of homepage
and search, desktop 1440px and mobile 390px (4x CPU slowdown, 150ms latency,
1.6 Mbps download / 0.75 Mbps upload). Use warm local Node server and disabled
browser cache; Google Fonts CSS stubbed, all other external requests blocked.
Record navigation timing, FCP, observed LCP and element, CLS session-window
maximum, long-task count/blocking time within the observation window, document
and resource encoded bytes, JS/CSS/image breakdown and largest resources.
Print individual samples and median summaries to CI logs, explicitly count
available LCP observations. Fixed two-second post-load window; timings are
informational, not Lighthouse score, INP, field CWV, or deployed Hostinger
performance. Require valid navigation and FCP measurements but no flaky speed
thresholds. No app source, lockfile, provider or deployment changes.

Stage 5c baseline (run 47437547875): all six CI jobs passed. Desktop LCP
homepage/search 96/76ms; throttled mobile 2588/2320ms, FCP 2308/2320ms,
load 3793/3659ms, CLS zero and no observed long tasks. Local encoded JS
460064/547948 bytes, CSS 99855 each, hero JPEG 130279 bytes. Local build
served without compression in these observations. Do not extrapolate to
Hostinger or enabled-result performance; deployed compression, fonts, real
network and live providers remain separate. Defer optimization until measured.

### Stage 5d — one-shot Alps browser CORS
Dedicated opt-in PR label verify-alps-browser-cors, never a regular CI job.
Build only the current public Alps client in memory; execute it through
Chromium on the genuine disabled staging HTTPS origin with ordinary CORS.
Bound supplier traffic to one catalog, one Geneva location search and at most
two fixed Geneva-Chamonix quote GETs (season discovery, explicit two-bag
basket), no credentials, redirects, retries, checkout or public activation.
Return sanitized status/count/price/link-validation summaries and browser
network/CORS categories; never supplier URLs or raw responses. The runner
IP is a single browser access observation, not visitor-wide reliability,
supplier usage-policy verification or actual affiliate conversion. The final
production origin must be checked separately. No change to deployed source.

Stage 5d browser run 47438367750 succeeded: all four GETs returned HTTP 200,
4316 active routes, three Geneva matches including the airport, three
validated winter prices EUR 247/251.75/294.50 and 5% reported discount.
No CORS or unexpected requests. Production origin and actual affiliate
credit still unverified. Regular CI run 47438356357 first failed Chrome
startup timeout, then completed all browser/performance observations but
failed with one stale interception ID. Increase startup allowance to 60s,
wait for a quiet network between navigations, match document responses by
loader ID and exact URL, and retain request-specific interception errors.
Only an invalid interception ID on an allowed local/font request with
independently confirmed Network.loadingFailed cancellation may be classified
as benign; all unmatched errors and unexpected external requests still fail.
No application changes and no repeat of live supplier probe.

### Stage 5e.1 — managed handler and credential isolation
Run 47439383680 passed all six CI jobs with zero unresolved/cancelled
interception errors. Stage 5d CORS success remains valid for staging.
Exercise 22 real data/status/login handlers and six sign-out handlers
with mocked TanStack transport, hostile flags, fake configured keys and
signed session. Require rejection before cookie verification, quotas or
upstream fetch, and privacy headers on private responses. This is direct
handler coverage, not a wire-level HTTP RPC penetration test.
Build the managed output with ten distinct fake secret markers, inspect
every public file (including compressed files) and check rendered
documents with the same fake runtime credentials. No real secrets used;
no dependency, public feature or application changes. Canary scan covers
literal values, not an exhaustive proof of all possible leaks.
Remaining gates: actual production ingress/IPv6 and WAF verification,
supplier usage limits, final origin CORS, deployment/rollback, SEO,
production activation policy. No merge, DNS changes or supplier activation.

### Stage 5e.2 — compiled HTTP RPC isolation
Stage 5e.1 run 47440136752 passed six jobs, 282 tests in 38 files and
public build scan (31 files, 895083 decoded bytes, no fake secret markers).
Extract generated RPC IDs from the actual compiled resolver manifest using
TypeScript AST, fail if expected functions are missing or ambiguous. POST
serialized requests through the real TanStack HTTP transport to 22
data/status/login functions and six sign-out functions; hostile flags,
fake credentials and signed cookies. Assert exact denied/signed-out result,
privacy headers, no new session cookie and no fake secret leakage.
Require 404 for seven sensitive file paths. A test-only preload blocks
and records attempted non-loopback fetch calls; require zero attempts.
No new public routes, dependencies or app changes. This is a local build
test, not a deployed Hostinger WAF/ingress assessment. Verify the new
wire-level checks in CI before continuing.

### Stage 5e.3a — managed RPC request body limit
Stage 5e.2 run 47441427877 passed all six jobs, all 28 wire-level RPC
functions, seven private paths, Chromium regression and zero supplier fetches.
Hostinger support reported staging CDN WAF disabled and no verified
infrastructure request-body limit. Enforce 64 KiB (65536 bytes) for managed
RPC requests before TanStack parsing. Check declared length and count actual
streamed bytes even without Content-Length. Preserve the original request
and native socket metadata. Reject oversized requests with HTTP 413 and
managed privacy headers; malformed/unreadable bodies return HTTP 400.
Exercise existing RPC fixtures, exact limit and one byte over with both
known length and chunked requests, plus multibyte UTF-8. No supplier traffic,
dependencies, legacy runtime policy, activation or deployment changes.
This bounds the app's RPC payload handling, not upstream proxy buffering,
connection-level resource use or all HTTP traffic. Staging verification and
WAF/production ingress checks remain separate gates.

### Stage 5e.3b — managed HTTP security headers
Stage 5e.3a run 47442868737 passed six jobs and all size boundary checks;
largest existing RPC fixture was 473 bytes (64 KiB ceiling).
Enforce CSP object-src none, base-uri self, frame-ancestors none, form-action
self and connect-src self plus the exact Alps public browser API origin.
External booking links are navigation, not connections or form actions.
Observe a stricter document CSP in Report-Only mode (no reporting endpoint,
no external report traffic); inline TanStack hydration needs nonce/hash work
before enforcing script-src. Allow Google Fonts CSS/fonts and inline styles
in that candidate. Add Permissions-Policy denying camera, microphone,
geolocation, payment and USB. Apply only to managed app responses, not
immutable static assets or the legacy runtime. HSTS is deferred to verified
production HTTPS/edge configuration; no shared temporary hostname pinning,
includeSubDomains or preload. Test real HTTP headers, existing cross-site
CSRF rejection, 413 responses and Chromium enforced CSP violations, with
report-only observations informational. Browser coverage still uses disabled
providers and stubbed fonts; enabled supplier behavior, genuine staging
headers/cache and final production ingress remain separate gates.
No provider activation, new dependencies, DNS or deployment changes.

### Stage 5e.3c — deployed staging security observations
Stage 5e.3b run 47443608334 passed all six jobs and cross-site RPC rejection.
Chromium recorded 80 report-only script-src-elem observations, no enforced
violations. Hostinger connector confirmed 2494827 automatically deployed,
Node 24, active SSL, HTTPS redirect, CDN on and cacheless mode off.
Extend the existing opt-in verify-hostinger-staging workflow with bounded
HTTPS/header/cache observations, same-host HTTP redirect, two 65537-byte
requests to a nonexistent RPC ID (declared and streamed), and private path
status checks without reading sensitive bodies. No supplier function is
invoked, no credentials or load tests. DNS family visibility is informational,
not verification of native IPv6 or IP-header overwrite. No direct-origin
probing or claims of WAF coverage; cache observations are not exhaustive.
Run only after the current branch deployment is confirmed. No app changes.

Stage 5e.3c run 47444725332 resolved both address families but every HTTP
request failed with transport timeouts; 48 downstream assertions did not
observe any HTTP response. Hostinger confirmed deployment completed and the
Node process listening, with no recorded app errors. Add bounded curl IPv4
and IPv6 HTTPS preflights against the public hostname, preserving TLS checks.
Log DNS, TCP, TLS and HTTP timing/status and select a healthy address family
(IPv4 preferred if both work). Confirm Node HTTPS separately, stop on
transport failure rather than multiply downstream failures. Keep all security
assertions; no WAF, DNS, runtime, supplier or application changes. A failed
IPv6 preflight does not prove a server-side IPv6 failure; the runner may lack
IPv6 connectivity. No public origin bypass or load probing.

Stage 5e.3c run 47445996965 restored IPv4 HTTPS (200), while the runner's
IPv6 TCP connection failed. All seven private paths, retired diagnostics and
HTTP redirect passed; both oversized RPC requests returned the expected 413
and body. Six assertions failed only because the public response appended
an additional CSP policy, upgrade-insecure-requests. Validate the exact
application directives semantically and allow only this observed addition,
with negative self-tests for weakened/missing/unknown/duplicate directives.
Cache assertions after CSP were not reached and require another run.
No application, security policy or Hostinger configuration changes.

### Stage 5e.3d / production cutover preparation
CI 226 and external staging verification 11 passed (runs 47446601681 and
47446671690). Dynamic HTML responses reported DYNAMIC; HSTS absent; IPv6
runner connection and final ingress trust unverified. No WAF controls exposed
by connector. Prepare the locked-first [cutover runbook](docs/hostinger-cutover.md)
and opt-in production HTTP workflow. Do not apply its label before authorized
domain connection. No app, SEO, supplier, DNS or hosting settings changes.

Production cutover: operator changed IONOS records and connected the final
hostname in hPanel. Hostinger confirmed the Node application was renamed,
SSL and HTTPS redirect active, and CDN enabled with operator approval.
Adapt locked-production verification to the final apex and www only, reusing
strict staging CSP checks, bounded nonexistent-RPC body checks, cache and
private-path checks. No provider activation, HSTS, DNS or application changes.

Production locked verification #1 (47449447969) passed on both final hosts.
IONOS nameservers authoritative; IPv4 only observed; HTTPS redirects work.
No HSTS or CDN cache marker observed, despite CDN enabled in hPanel. Host
robots override remains pending. Add exact-apex managed GET/HEAD navigation
redirect (308), preserve path/query on fixed HTTPS www origin, leave RPC and
retired diagnostics unchanged. Nitro static assets may bypass SSR; verify
edge-wide canonical behavior separately if needed. No HSTS until live CDN
and rollback compatibility verified; no production IP trust, supplier or
SEO release changes. External verifier now requires canonical redirect and
logs non-sensitive edge observations.

Production locked verification #3 (47454297227) passed after DNS migration.
Authoritative nameservers aster.dns-parking.com and helios.dns-parking.com;
both hosts resolve IPv4 and IPv6. All sampled application responses observed
server hcdn and request marker; dynamic HTML DYNAMIC. Canonical redirects,
64 KiB limit, retired diagnostics and private paths passed. HSTS absent;
robots override pending. Require approved DNS and CDN markers in subsequent
checks, and distinguish IPv6 transport failure on CI from actual reachability.
No supplier, origin-trust, app, DNS or hosting settings changes.

Production locked verification #4 (47454652975) and CI #233 passed. Both
IPv4 probes returned expected HTTPS status and CDN markers; both IPv6 TCP
probes failed immediately from the runner, so IPv6 remains unverified.
Add a five-minute HSTS pilot (max-age=300) to managed application responses
on the exact two production hostnames, including apex redirects and RPC
errors. Browsers ignore HSTS on HTTP; no reliance on forwarded TLS headers.
No includeSubDomains/preload. Local smoke tests verify host scoping and the
external verifier requires the exact header over public HTTPS. Static assets
and edge-generated responses may bypass the application; edge-wide HSTS is
not claimed. Preserve TLS on rollback; stop serving the pilot and let the
short cached policy expire, or serve max-age=0 over valid HTTPS if needed.
No supplier access, DNS, IP trust or SEO changes.

Production HSTS pilot verified by external run #5 (47455170571), CI #234.
Hostinger support reports direct-origin HTTPS reachable, no guarantee of
trusted X-Real-IP or universal loopback peer, WAF disabled, IPv6 transport
unverified. Operator deferred additional security infrastructure. Prepare
Transferise-only managed public opt-in (ARF_MANAGED_TRANSFERISE_PUBLIC_ENABLED
plus existing PUBLIC_TRANSFER_SEARCH_ENABLED and TRANSFERISE_PUBLIC_ENABLED,
all explicit true) using the existing durable SQLite quota with a fixed shared
identity: 6 quotes / 24 places per minute across all visitors, plus existing
weighted global limit. No proxy header trust. Canonical host and origin
required but not authentication. Other managed providers/previews remain
locked. No flag or credential change, no supplier traffic authorized. Shared
quota can be exhausted by abusive clients; not a per-visitor limit or daily
supplier cap. Verify store and approve release separately.

Joint public rollout preparation: Transferise and Alps2Alps are the only
current LiveProviderIds. Enable both independently via explicit managed flags
and the public master switch. Alps uses existing keyless browser API, not
our server quota; verify CORS on the final origin with the bounded one-shot
workflow while search is locked. Transferise retains shared durable quota.
GetTransfer route_info lacks verified booking URL, baggage and expiry;
Intui preview lacks verified affiliate links and public location mapping.
Do not present diagnostic prices as actionable offers. Keep their private
previews locked. No environment or credential changes in this commit.
