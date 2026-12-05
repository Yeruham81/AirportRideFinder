import { createFileRoute } from "@tanstack/react-router";
import { LegalPage, LegalSection, legalLinkClass } from "@/components/layout/LegalPage";

export const Route = createFileRoute("/terms-of-use")({
  head: () => ({
    meta: [
      { title: "Terms of Use | AirportRideFinder" },
      { name: "description", content: "Terms for using AirportRideFinder to compare airport transfer offers and book with independent providers." },
      { name: "robots", content: "noindex, follow" },
    ],
    links: [{ rel: "canonical", href: "https://www.airportridefinder.com/terms-of-use" }],
  }),
  component: TermsOfUse,
});

function TermsOfUse() {
  return (
    <LegalPage title="Terms of Use">
      <p>These terms explain the conditions for using AirportRideFinder, an independent airport transfer comparison website operated by Moshe Barak. They apply to your use of our website and do not replace the terms of any transfer provider you choose.</p>

      <LegalSection title="1. Our role">
        <p>AirportRideFinder helps you find and compare offers from participating third-party providers. We do not operate vehicles, provide transportation, accept transfer reservations or collect payment for transfers. We are not a party to the contract for transportation between you and the provider.</p>
        <p>The comparison service is free to use. We may earn a commission when you book through a referral link. Our results cover participating providers and available routes, not every provider or offer in the market.</p>
      </LegalSection>

      <LegalSection title="2. Offers, availability and prices">
        <p>Offers are based on the search details you supply and information available from participating providers at the time of the request. Prices, availability, vehicle details, luggage capacity and inclusions can change. Results may be incomplete, delayed or temporarily unavailable.</p>
        <p>A displayed price is not a confirmed reservation or a guarantee of the final amount. The provider's booking page determines the final price, currency, taxes, applicable charges, availability and booking conditions. Check these details before completing a reservation.</p>
        <p>Vehicle categories are used to facilitate comparison and may group vehicles of similar types. A category or illustrative vehicle description is not a guarantee of a particular model. Check passenger capacity, luggage, child seats, accessibility and any other requirements directly with the provider.</p>
      </LegalSection>

      <LegalSection title="3. Booking, payment and support">
        <p>When you choose an offer, you leave AirportRideFinder and continue on the provider's website. Any booking, payment, confirmation, amendment, cancellation, refund or complaint concerning the transfer is handled by the provider under its own terms and applicable law.</p>
        <p>Review the provider's pickup instructions, waiting-time rules, flight-delay arrangements, cancellation policy, inclusions and any restrictions. Allow enough time for your journey and obtain confirmation directly from the provider.</p>
        <p>Contact your booking provider for urgent travel assistance, driver details or problems with an existing reservation. AirportRideFinder cannot confirm, amend or cancel bookings on your behalf.</p>
      </LegalSection>

      <LegalSection title="4. Responsible use">
        <p>Provide accurate search details and use the website lawfully. Do not attempt unauthorized access, bypass rate limits, disrupt the service, submit malicious content, impersonate others or conduct automated bulk extraction or commercial redistribution without permission.</p>
        <p>We may apply reasonable technical limits or restrict abusive access to protect the service and participating providers. We may also update or temporarily suspend functionality as needed.</p>
      </LegalSection>

      <LegalSection title="5. External content and intellectual property">
        <p>The website and its original content are protected by applicable intellectual property laws. Provider names, trademarks and information belong to their respective owners. You may use the website for ordinary comparison and travel planning. External sites are governed by their own terms and policies.</p>
      </LegalSection>

      <LegalSection title="6. Responsibility and consumer rights">
        <p>We aim to present useful, accurate comparisons but cannot guarantee uninterrupted access, complete market coverage or the continuing accuracy of third-party information. The transfer provider is responsible for the transportation service it agrees to supply.</p>
        <p>To the extent permitted by applicable law, we are not responsible for losses arising solely from a provider's acts or omissions, changes to third-party prices or availability, or a contract entered into with a provider. Nothing in these terms excludes or restricts liability that cannot lawfully be excluded, or limits mandatory consumer rights, remedies or our responsibility for our own conduct where the law requires it.</p>
      </LegalSection>

      <LegalSection title="7. Privacy and updates">
        <p>Our <a className={legalLinkClass} href="/privacy-policy">Privacy Policy</a> explains how we handle information and optional analytics. We may update these terms as the website changes. Changes do not override rights or obligations that have already arisen under applicable law.</p>
        <p>For questions about these terms or the comparison website, contact Moshe Barak at <a className={legalLinkClass} href="mailto:contact@airportridefinder.com">contact@airportridefinder.com</a>. For questions about an existing booking, contact your transfer provider.</p>
      </LegalSection>
    </LegalPage>
  );
}
