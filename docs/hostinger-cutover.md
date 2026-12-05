# Hostinger production cutover — locked first

## Baseline (2026-12-05)

Staging external workflow 47446671690 (#11) and CI 47446601681 (#226) passed.
The staging CDN returned DYNAMIC for the sampled HTML pages, and the two
oversized RPC probes returned 413. Private paths were inaccessible. IPv4 TLS
worked; IPv6 TCP was not reachable from the runner. HSTS was absent. The
reported CDN WAF is disabled; the available Hostinger connector does not
expose WAF controls. No proof of origin isolation or IPv6 header overwrite
on the final hostname exists. Hostinger lists no linked production domain.
These are observations, not an authorization to activate suppliers.

## 1. Before changing any DNS

- Obtain operator approval for a cutover window; agree who can revert DNS.
- Identify the authoritative DNS provider from live NS records. Export the
  complete authoritative zone (including TTLs); record apex and www A/AAAA,
  CNAME/ALIAS and current destination. Do not assume an empty Hostinger DNS
  zone is authoritative. Keep the previous deployment and its domain
  configuration recoverable. Do not delete old hosting or credentials.
- Record the current working old-site release, SSL, redirects and provider
  flags; record the tested managed commit, staging deployment and rollback
  build. Confirm the old site can still be restored.
- Obtain the exact Hostinger connection instructions and required records.
  Do not infer IPs from CDN DNS or change nameservers wholesale.
- Confirm all ten provider/preview flags are explicitly false in hPanel
  (masked values cannot prove their state). Retain the server-only budget
  directory and HMAC secret; never log, copy into Git or replace masked
  environment values. Confirm private storage survives deployment.
- Maintain the hard server-side provider deny, noindex/no-store, retired
  diagnostic routes and managed robots disallow. Do not merge or relax any
  policy merely to attach the domain. Verify origin isolation and whether
  WAF protection is available; document acceptance of residual risk if not.

## 2. Attach and verify with all providers locked

- With explicit approval, attach the final domain to the intended Node app
  using the supported hPanel process, then update only required web DNS
  records. Preserve unrelated MX/TXT/verification records. Avoid stale AAAA
  routing to the previous host; verify both families against actual target.
- Confirm SSL and HTTP-to-HTTPS redirects for apex and www, canonical
  https://www.airportridefinder.com/, no unexpected redirect destinations.
  If the temporary hostname remains assigned, check it stays noindex. hPanel has replaced it with the final hostname; do not probe an unassigned hostname. Establish canonical apex
  redirect once supported. Do not redirect the production domain to staging.
- Read Hostinger deployment status and settings again; verify the expected
  branch/commit. Only after routing is confirmed, apply PR label
  verify-hostinger-production-locked to run the opt-in locked-site workflow.
  It performs small GET observations and two bounded oversized requests to a nonexistent RPC ID; no provider RPCs, credentials,
  bookings, or supplier traffic. It is intentionally not a DNS change trigger.
- Validate the final hostname's actual proxy trust, native peer behavior,
  overwritten client IP (IPv4 and IPv6 where available), and direct-origin
  restrictions with Hostinger. No new public diagnostics or broad IP trust.
  Keep production client-budget keys denied until validation succeeds.
- Recheck WAF options and residual risks. Add HSTS only after stable HTTPS
  and rollback compatibility are confirmed (start short, no preload or
  includeSubDomains without separate review). Verify edge headers.
- Confirm cache isolation on dynamic and RPC responses, private storage,
  provider egress and quota safeguards. Recheck genuine final-origin Alps
  CORS separately after permission for its limited read-only supplier test.

## 3. Stop / rollback criteria

Stop on unexpected host, TLS failure, wrong deployment, public indexing
while locked, active search/preview, exposed files, missing security
headers, budget/ingress uncertainty or sustained HTTP errors. Do not open
provider access to diagnose. Preserve logs without credentials.
If a DNS cutover has been approved and rollback is needed, restore the
recorded authoritative web records (including prior AAAA state), restore the
previous routing/application if required, and verify DNS/HTTPS from more
than one network. Keep the new deployment locked and noindex. Propagation
depends on TTL and resolvers; do not promise instantaneous recovery.
No rollback operation should overwrite unrelated mail/verification records.
A DNS rollback and application rollback are different operations.

## 4. Separate release gates (not part of DNS cutover)

- Production ingress trusted only after verification and reviewed code;
  fail closed on unknown hosts, untrusted proxy or unavailable durable store.
- Stage supplier access one at a time, using approved credentials and
  quotas, read-only quote checks and correct CORS/affiliate destinations.
  Explicit operator approval is required before enabling public traffic.
- Separately release SEO: public landing page indexable on canonical www
  only; retain noindex for search, previews, RPC/errors and temporary host.
  Update managed build robots rules and verify the CDN does not override
  them; verify sitemap/canonical and public crawlability before submission.
- Review full script CSP nonce/hash hardening separately (report-only is
  not enforcement); do not relax the existing enforced CSP.
- Keep previous site and rollback record until final health is verified.

No DNS changes, supplier enablement, production trust or SEO switch is
performed by this document or its companion workflow.

## Final-domain evidence (2026-12-05)
Locked verification #3 (47454297227) passed through Hostinger CDN after the
operator moved authoritative DNS. Both hosts resolve A and AAAA; IPv6
transport and header behavior still require separate validation. HSTS absent;
robots override pending. CDN headers are evidence of sampled public routing,
not direct-origin isolation. Keep suppliers locked until ingress is verified.

HSTS pilot: managed application responses on apex and www use max-age=300
only, pending live verification through CDN. No subdomains or preload.
Retain valid HTTPS during rollback; the header alone does not verify
edge-generated/static responses. Longer HSTS requires separate approval.

Operator decision: defer new session/CAPTCHA/WAF and additional quota layers.
Hostinger reports direct origin HTTPS reachable and visitor IP not guaranteed.
Do not enable production IP trust. A separate Transferise-only opt-in uses
existing SQLite quotas with one fixed shared identity for all managed requests;
6 quotes / 24 places per minute across all visitors plus global cost budget.
This is a conservative shared cap, not per-client protection. All three
explicit flags and valid production credential required; absence of durable
store denies access. No other providers or previews unlocked. Require operator
approval and production store validation before setting flags. Risks remain:
quota exhaustion, no daily supplier cap, origin bypass and unverified IPv6.

Joint rollout approved: prepare the two public-ready providers together.
Require successful final-origin Alps CORS (max four read-only GETs) and
Transferise durable-store verification before enabling flags in hosting.
Public master switch plus each provider switch and managed opt-in required.
Alps browser requests do not consume server SQLite quota. GetTransfer and
Intui need actionable offer and booking-link integration before public use;
remain locked. No other provider or SEO release in this change.
