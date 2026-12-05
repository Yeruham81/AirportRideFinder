import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, LegalSection, legalLinkClass } from "@/components/layout/LegalPage";

export const Route = createFileRoute("/privacy-policy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | AirportRideFinder" },
      { name: "description", content: "How AirportRideFinder uses search information, optional analytics and cookies." },
      { name: "robots", content: "noindex, follow" },
    ],
    links: [{ rel: "canonical", href: "https://www.airportridefinder.com/privacy-policy" }],
  }),
  component: PrivacyPolicy,
});

function PrivacyPolicy() {
  return (
    <LegalPage title="Privacy Policy">
      <p>This policy explains how AirportRideFinder handles information when you use our independent airport transfer comparison service. It covers this website, not the separate websites of transfer providers. AirportRideFinder is operated by Moshe Barak, who is responsible for the processing of personal information by this website.</p>

      <LegalSection title="1. Information used to provide comparisons">
        <p>When you search, we use the pickup and destination information you enter or select, travel date and time, time zone, passenger numbers (including children and infants), luggage and equipment requirements, child-seat requirements, currency and other search preferences. We also use technical identifiers needed to match requests and results.</p>
        <p>The comparison service does not require an account, passenger names, passport information, contact details or payment details. Please do not enter personal or sensitive information in the location search fields.</p>
        <p>Providing travel details is voluntary, but we cannot return relevant comparisons without the required information. Search parameters may appear in your browser's address bar or history, and may be included if you copy or share a search URL.</p>
      </LegalSection>

      <LegalSection title="2. Transfer providers and affiliate links">
        <p>To suggest locations and request available offers, we send relevant search details to the participating providers. Our current public integrations are Transferise and Alps2Alps. Transferise requests are made through our server; Alps2Alps requests may be sent directly from your browser, exposing ordinary connection information such as your IP address to that provider.</p>
        <p>When you follow a booking link, the provider may receive travel details and a partner or referral identifier. We may receive a commission if you book through a referral link. Providers may use their own tracking technologies and process information independently under their own privacy policies.</p>
        <p>Reservations, passenger contact details and payment information are handled on the provider's website, not through AirportRideFinder. See the privacy notices of <a href="https://transferise.com/privacy/" className={legalLinkClass} rel="noreferrer" target="_blank">Transferise</a> and <a href="https://www.alps2alps.com/privacy/" className={legalLinkClass} rel="noreferrer" target="_blank">Alps2Alps</a>.</p>
      </LegalSection>

      <LegalSection title="3. Technical information and website operation">
        <p>Our hosting and delivery infrastructure (Hostinger) may process IP addresses, request URLs, timestamps, browser information and diagnostic information to deliver and protect the website. Technical logs may contain search URLs. Our service also uses limited operational error information and shared request counters to prevent abuse and manage availability.</p>
        <p>Google Fonts is used to display website fonts. Requests to Google Fonts may disclose connection and browser information independently of your analytics choice.</p>
        <p>We use information needed to provide the requested service, protect and maintain the website, diagnose errors and comply with applicable legal obligations. Where the GDPR applies, the relevant bases include performance of a requested service where applicable, legitimate interests in secure and reliable operation, and compliance with legal obligations. Optional analytics is based on consent.</p>
      </LegalSection>

      <LegalSection title="4. Cookies and optional analytics">
        <p>We store your analytics preference and the time of your choice in your browser's local storage under <code className="break-all">arf.analytics-consent.v1</code>. This preference is designed to remain valid for up to 180 days. It is needed to remember whether you have accepted or rejected analytics.</p>
        <p>Google Analytics 4 is optional and is not initialized on the website unless you accept analytics. It helps us understand website use, search success, filters and outbound provider clicks. It may use identifiers such as <code>_ga</code> and <code>_ga_*</code> cookies, device and browser information, approximate location and interaction data. Google processes connection IP addresses during collection; see Google's documentation for its handling of these addresses.</p>
        <p>Our configured measurement events include page views, passenger and luggage counts, selected currency, counts of offers and providers, provider and vehicle category for outbound clicks, and filter or refresh activity. Our custom analytics payloads exclude detailed pickup and destination information, travel dates and times, full search URLs and booking URLs. Advertising consent is denied and advertising personalization signals are disabled in our tag configuration.</p>
        <p>You can accept or reject analytics without losing access to search. Use Cookie settings in the website footer to change or withdraw your choice. On withdrawal, our website disables subsequent analytics measurement and attempts to remove its Google Analytics cookies. Withdrawal does not automatically erase information previously collected.</p>
        <p>See <a href="https://policies.google.com/privacy" className={legalLinkClass} rel="noreferrer" target="_blank">Google's privacy policy</a>, <a href="https://support.google.com/analytics/answer/11397207?hl=en" className={legalLinkClass} rel="noreferrer" target="_blank">Google Analytics cookie information</a> and <a href="https://support.google.com/analytics/answer/6004245?hl=en" className={legalLinkClass} rel="noreferrer" target="_blank">Google Analytics data safeguards</a>.</p>
      </LegalSection>

      <LegalSection title="5. Retention and international processing">
        <p>Search information is used to request and display offers; we do not maintain a dedicated personal search-history or customer booking-history database. Browser history, technical logs and provider records may persist separately.</p>
        <ul className="list-disc space-y-2 pl-6">
          <li>Google Analytics: our property is configured to retain applicable user and event data for 14 months, without resetting the user-data retention period on new activity. Standard aggregated reports are not subject to the same retention setting.</li>
          <li>Website access logs: Hostinger states that its website access logs are retained for up to 7 days. Separate application error and security logs are retained according to operational, security and troubleshooting needs and the hosting service's retention arrangements.</li>
          <li>Request counters: operational counters use short expiry windows and expired entries are removed during subsequent budget operations.</li>
          <li>Email correspondence: general enquiries are intended to be deleted within 12 months after resolution, unless longer retention is necessary for an ongoing matter, legal obligations, security or the establishment, exercise or defence of legal claims. Business correspondence is retained as needed for the relationship and applicable obligations.</li>
        </ul>
        <p>Hosting, analytics, email and transfer providers may process information in countries other than your own. Privacy and transfer arrangements depend on the recipient, location and applicable law. Where required, international transfers must be supported by appropriate legal mechanisms, such as an applicable adequacy decision or contractual safeguards.</p>
        <p>Further information about the service providers' processing and transfer arrangements is available in the <a href="https://www.hostinger.com/legal/dpa" className={legalLinkClass} rel="noreferrer" target="_blank">Hostinger Data Processing Addendum</a>, <a href="https://business.safety.google/adsdatatransfers/" className={legalLinkClass} rel="noreferrer" target="_blank">Google international data transfer information</a> and <a href="https://www.zoho.com/privacy.html" className={legalLinkClass} rel="noreferrer" target="_blank">Zoho Privacy Policy</a>. You can contact us for information about the safeguards applicable to your data and how to obtain a copy where relevant.</p>
      </LegalSection>

      <LegalSection title="6. Your rights">
        <p>Depending on applicable law, you may have rights to access and correct personal information, request deletion or restriction, object to processing, obtain a portable copy, or withdraw consent. You may also complain to the relevant data protection authority. We may need to verify your request and can only act on information we can reasonably identify. For data handled by an independent booking provider, contact that provider directly.</p>
      </LegalSection>

      <LegalSection title="7. Contact and changes to this policy">
        <p>For privacy questions or requests relating to your personal information, contact Moshe Barak at <a className={legalLinkClass} href="mailto:contact@airportridefinder.com">contact@airportridefinder.com</a>.</p>
        <p>If you contact us by email, we use your email address, message and any information you choose to provide to respond, manage correspondence and meet applicable legal obligations. Our email service is provided by Zoho Mail. Please do not send payment information or sensitive personal information unless necessary.</p>
        <p>We will update this policy when our processing activities or applicable requirements change.</p>
        <p>See also our <a className={legalLinkClass} href="/terms-of-use">Terms of Use</a>.</p>
      </LegalSection>
    </LegalPage>
  );
}
