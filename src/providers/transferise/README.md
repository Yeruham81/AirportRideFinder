# Transferise private sandbox preview

`/transferise-preview` is separate from the public comparison, disabled by default,
and uses the existing private preview password/session signing secret. All API
requests originate on the server after authentication. Location suggestions are
debounced while typing; quotes are requested only on explicit submission.

Set these **on the hosting server**, never as `VITE_*` or in source control:

```text
TRANSFERISE_SANDBOX_PREVIEW_ENABLED=true
TRANSFERISE_SANDBOX_API_KEY=<your tfx_test_ sandbox key>
INTUI_PREVIEW_ACCESS_PASSWORD=<existing private preview password>
INTUI_PREVIEW_SESSION_SECRET=<existing signing secret>
```

Use the existing deployment-level access control and WAF/shared limiter covering
the preview and Start server functions. In-process rate limiting is supplementary
and shared with the other previews. No key is returned to the browser.

## Manual verification

1. Open `/transferise-preview`, unlock it, type `Antalya` into Pickup and choose
   the airport from the actual provider suggestions. Type `Rixos` in Destination
   and choose the intended hotel. The old three-preset dropdown is no longer used.
2. Suggestions are fetched automatically after 2 characters and 350 ms without
   typing. Only real API records are shown; a small 5-minute local cache may also
   suggest previously returned places from the first character. Keyboard arrows
   and Enter or a mouse click select an item. Editing the text immediately clears
   its selected ID and any previous quote. Late responses cannot replace current
   suggestions. Typing has its own per-minute limit, separate from quote searches.
   An empty short-prefix reply is merged with matching unexpired provider records
   already fetched (for example, shortening `RIX` to `RI` preserves known Rixos
   records). Initial two-character empty replies ask the user to keep typing;
   the UI does not claim the provider universally requires three characters.
3. Check the pickup time zone (inferred for known airports/countries, otherwise
   select it explicitly), pickup date/time, passengers and currency. Submit a
   quote. The server re-queries each selected place's original search and requires
   its exact ID to still be returned before calling `quote`. Browser text/labels
   and manually supplied IDs cannot bypass provider-database verification.
   Test other covered pairs and the reverse direction where supported. A place
   being found does not guarantee the provider prices every pair of places.
4. If the response explicitly has `test: true` and returns a valid HTTPS
   `transferise.com` URL, manually open **Open sandbox booking page**. The URL and
   referral parameters are preserved. It is a route link, not a promise that a
   particular vehicle is preselected. Check the developer console for attribution
   and the sandbox checklist; this preview cannot verify that console remotely.
5. If `test` is absent or false, no checkout link is shown, even if prices are
   returned. Ask Transferise to confirm the sandbox response contract before
   opening any unverified checkout. No live checkout is inferred from URL shape.

This code creates **no bookings**, sends no traveller details and performs no
payments. No go-live request is automated. A live `tfx_` key is rejected before
any network call. Production approval/commission remains a separate step.

## Price integrity

Only positive, parseable `per_vehicle` prices in the requested currency, with
enough passenger capacity, are displayed. Per-person offers are omitted so they
cannot be mistaken for the total fare. All money is integer minor units, with no
conversion or markup. No results or booking link are fabricated.

References reviewed on 2026-11-08:
- https://transferise.com/developers/docs
- https://transferise.com/developers

Automated tests mock every response; a real quote requires the user's server-side
sandbox key and a deployment environment with outbound HTTPS access.





## Separate approved production quote/referral preview

After Transferise approves the partner account, `/transferise-production-preview`
uses the same form and login as the sandbox, with its own cookie and server-only
live secret. It is disabled by default and is not in the public comparison.
Configure these values in the **application hosting runtime**, not just GitHub
Actions, and keep the existing access/password/session/WAF protections:

```text
TRANSFERISE_PRODUCTION_PREVIEW_ENABLED=true
TRANSFERISE_PRODUCTION_API_KEY=<rotated live tfx_ key, never tfx_test_>
```

Keep `TRANSFERISE_SANDBOX_API_KEY` unchanged. There is no credential fallback in
either direction. Do not put the live key into chat, GitHub files or `VITE_*`.
Only read-only `places` and `quote` GETs are implemented; every quote revalidates
selected locations and requires the API to return `test:false`. Prices are shown
unchanged in the requested currency.

A returned HTTPS `transferise.com/search` URL must contain exactly `ref=p4`,
without test flags or credentials. It passes through the central booking-link
resolver unchanged. Missing/unverified tracking disables the referral button
while retaining valid prices. The five-minute local refresh policy is not a
supplier guarantee of fare validity. The route link does not preselect a vehicle.

Manual production verification:
1. Confirm Transferise's domain settings include `airportridefinder.com` and
   `www.airportridefinder.com` in addition to any retained preview domain. Ask
   Transferise if a server request is denied by their domain policy.
2. Open the private production route and run one future route search. Check the
   dates, local time zone, passengers, currency and vehicle prices.
3. Manually open **Continue to Transferise**, verify the route details and `ref=p4`
   on their site, and stop before submitting a real booking or payment.
4. Check the Transferise console for quote/click attribution. Completed-booking
   commissions cannot be verified by a quote/click test.

Live checkout is real. This application never calls `book`, `update`, `cancel`
or a payment API. All automated tests use mocked responses and fake credentials.
Production approval email states a 5% commission on completed transfers, paid
monthly; commission is not added to the displayed price.

Production reference reviewed on 2026-11-29:
https://transferise.com/developers/docs
