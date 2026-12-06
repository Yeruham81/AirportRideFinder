import { createFileRoute } from "@tanstack/react-router";
import { Scale, ShieldCheck, ExternalLink } from "lucide-react";
import heroImage from "@/assets/hero-airport.jpg";
import heroDesktop from "@/assets/hero-airport-desktop.webp";
import heroMobile from "@/assets/hero-airport-mobile.webp";
import { LiveSearchForm } from "@/components/live/LiveSearchForm";
import { getLiveSearchAvailability } from "@/search/live-transferise.functions";
import { LIVE_COPY as COPY } from "@/content/strings";

const HOME = "https://www.airportridefinder.com/";
const SITE_NAME = "AirportRideFinder";
const TITLE = "Compare Airport Transfer Prices Worldwide | AirportRideFinder";
const DESCRIPTION = "Compare airport transfer prices from independent providers worldwide, find offers for your route and book directly with your chosen provider.";
const SOCIAL_IMAGE = new URL(heroImage, HOME).href;
const SOCIAL_ALT = "Airport terminal and ground transportation";
const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": HOME + "#organization", name: SITE_NAME, url: HOME,
      description: "Independent airport transfer comparison platform." },
    { "@type": "WebSite", "@id": HOME + "#website", url: HOME, name: SITE_NAME,
      inLanguage: "en", publisher: { "@id": HOME + "#organization" } },
    { "@type": "WebPage", "@id": HOME + "#webpage", url: HOME, name: TITLE,
      description: DESCRIPTION, inLanguage: "en", isPartOf: { "@id": HOME + "#website" },
      mainEntity: { "@id": HOME + "#service" } },
    { "@type": "Service", "@id": HOME + "#service", name: "Airport transfer price comparison",
      serviceType: "Airport transfer comparison", url: HOME,
      description: "Compare available airport transfer offers and continue to the chosen independent provider to book.",
      provider: { "@id": HOME + "#organization" } },
  ],
};
// Static, route-specific data only. No search parameters or supplier prices.
const JSON_LD = JSON.stringify(structuredData).replace(/</g, "\\u003c");

export const Route = createFileRoute("/")({
  loader: async () => getLiveSearchAvailability(),
  head: ({ loaderData }) => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:type", content: "website" },
      { property: "og:url", content: HOME },
      { property: "og:image", content: SOCIAL_IMAGE },
      { property: "og:image:type", content: "image/jpeg" },
      { property: "og:image:alt", content: SOCIAL_ALT },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: TITLE },
      { name: "twitter:description", content: DESCRIPTION },
      { name: "twitter:image", content: SOCIAL_IMAGE },
      { name: "twitter:image:alt", content: SOCIAL_ALT },
      { name: "robots", content: loaderData?.enabled ? "index, follow" : "noindex, nofollow" },
    ],
    links: [{ rel: "canonical", href: HOME }],
  }),
  component: Index,
});

const POINTS = [
  {
    Icon: Scale,
    title: "Like-for-like comparison",
    body: "Offers are matched by route, group size and vehicle class.",
  },
  {
    Icon: ShieldCheck,
    title: "Provider information",
    body: "See vehicle and baggage details supplied for your search.",
  },
  {
    Icon: ExternalLink,
    title: "Book with the provider",
    body: "You complete booking and payment on the provider's own site.",
  },
];

function Index() {
  const availability = Route.useLoaderData();
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON_LD }} />
      <section className="relative overflow-hidden">
        <picture className="contents">
          <source media="(max-width: 639px)" srcSet={heroMobile} type="image/webp" />
          <img
            src={heroDesktop}
            fetchPriority="high"
            alt=""
            width={1920}
            height={800}
            className="absolute inset-0 h-full w-full object-cover object-right"
          />
        </picture>
        <div className="absolute inset-0 bg-hero-fade" aria-hidden />
        <div className="relative mx-auto max-w-7xl px-4 pb-10 pt-10 sm:px-6 sm:pt-14 lg:pb-14">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-teal">
            <span className="size-1.5 rounded-full bg-teal" aria-hidden /> {COPY.heroEyebrow}
          </p>
          <h1 className="mt-3 max-w-2xl font-display text-3xl font-extrabold leading-tight text-foreground sm:text-5xl">
            {COPY.heroTitle}
          </h1>
          <p className="mt-3 max-w-xl text-base text-muted-foreground sm:text-lg">
            {COPY.heroSubtitle}
          </p>
          <div className="mt-8">
            <LiveSearchForm availability={availability} />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6" aria-labelledby="how-it-works">
        <div className="text-center">
          <h2 id="how-it-works" className="font-display text-2xl font-bold">
            Search, compare and book
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Available providers depend on your route and travel details.
          </p>
        </div>
        <ul className="mt-6 grid gap-4 sm:grid-cols-3">
          {POINTS.map(({ Icon, title, body }) => (
            <li key={title} className="flex gap-3 rounded-xl border bg-card p-4 shadow-card">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div>
                <h3 className="text-sm font-bold text-foreground">{title}</h3>
                <p className="text-sm text-muted-foreground">{body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
