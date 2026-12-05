# Legal publication checklist (stage 10.1–10.2)
 
These are English-language review drafts, not approved legal notices. Do not merge or publish until the missing facts have been confirmed and the draft markers removed. Keep the public search service and its existing index controls unchanged in this PR.

- Operator/controller name confirmed by owner: Moshe Barak. Public contact and privacy email confirmed operational by owner: contact@airportridefinder.com (Zoho Mail). Do not publish the administrative mailbox. Owner requests name and public email only. Do not publish additional personal information; confirm whether applicable business-disclosure or privacy law requires an additional correspondence address or other details before release.
- GA4 retention confirmed by owner: 14 months, reset user data on new activity off. Public policy now describes these settings; no change to the analytics tag.
- Hostinger documents website access log retention up to 7 days; its published standard DPA applies to customers. Do not infer a 30-day runtime log deletion rule from the API's one-month retrieval window. Verify error-log rotation/retention, CDN log retention and processing locations; stage 10.4 should address any operator-controlled logs. The public draft uses retention criteria rather than an unverified fixed error-log period.
- General correspondence: proposed operational policy of deletion within 12 months of resolution with necessary exceptions. Establish a manual mailbox review process; no automated deletion has been enabled. 
- Provider notices located and linked (Transferise and Alps2Alps); confirm applicable transfer safeguards and referral data arrangements under the actual agreements.
- Review Google data-processing terms in the GA property/account, request/review Zoho DPA from the organization administrator account, and confirm applicable transfer mechanisms for all recipients before release. Public links describe published arrangements, not proof of signed contracts or account-specific compliance.
- Confirm applicable legal requirements (including Israeli Privacy Protection Law section 11 where applicable, GDPR Art. 13 and applicable consumer law), legal bases and rights procedures; obtain professional legal review where necessary. No absolute immunity, blanket waiver, invented registration, DPO, governing law or guarantee of legal compliance.
- Confirm effective date and any operator-specific business disclosures before release. Replace draft messages in LegalPage and both legal routes with verified information.
- Verify cookie settings (accept/reject/withdrawal) from the legal pages in a browser. The analytics route allowlist remains / and /search; legal routes stay noindex and are excluded from the sitemap under the existing root-only indexing policy.
- Stage 10.3 contact page/form and any additional associated privacy disclosures are separate. Public mailto links and email correspondence disclosures are included here; no contact form, SMTP integration or monitoring is added.
 
Official references used for review:
- https://eur-lex.europa.eu/eli/reg/2016/679/oj/eng/ (GDPR, particularly Art. 13)
- https://www.gov.il/he/pages/duty_to_notify (Israeli Privacy Protection Authority)
- https://support.google.com/analytics/answer/7667196 (GA retention)
- https://support.google.com/analytics/answer/11397207 (GA cookies)
- https://support.google.com/analytics/answer/6004245 (GA safeguards)
- https://www.hostinger.com/support/how-long-hostinger-keeps-website-access-logs/ (access logs)
- https://www.hostinger.com/legal/dpa (Hostinger DPA)
- https://business.safety.google/adsdatatransfers/ (Google transfers)
- https://www.zoho.com/privacy.html (Zoho privacy and DPA)
- https://transferise.com/privacy/ (Transferise)
- https://www.alps2alps.com/privacy/ (Alps2Alps)
