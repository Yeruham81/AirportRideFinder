# Global location UI preview (stage 3)

The production form remains unchanged by default. Separate switches
ARF_GLOBAL_LOCATION_UI_ENABLED and ARF_GEOAPIFY_ENABLED are both off.
The preview uses the existing combobox and visual style, with 350 ms debounce,
early local server catalogue results, parallel Geoapify and existing supplier
search, an explicit forward-search action, and soft country bias for the other
field when a global record was selected. The catalogue is server-only.
No raw API secrets or coordinates are sent to quote URLs. Global selections
cannot submit or initiate any quotes until stage 4 supplier mapping is completed.
Legacy provider records can still be selected and submitted. No global IDs
are accepted by existing quote validation.

The new RPCs require explicit managed-host opt-in, canonical origin/host and
a separate durable shared lookup quota (40/min). Each upstream Geoapify call
also consumes the earlier 12/min and 80/hour quota. No IP headers trusted.
Origin checking is not authentication. Do not enable publicly yet.
Before live activation, complete source identity mapping and server-side
revalidation, consent/privacy disclosure review and full browser verification.
