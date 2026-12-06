// Public GA4 measurement ID, not a secret. No Google code executes until opt-in.
export const MEASUREMENT_ID = "G-Y7CJTR9LW1";
export const SITE_ORIGIN = "https://www.airportridefinder.com";
const CONSENT_KEY = "arf.analytics-consent.v1";
const MAX_AGE = 180 * 86400_000;
const DISABLE_KEY = "ga-disable-G-Y7CJTR9LW1";
export type AnalyticsConsent = "granted" | "denied";
type TagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  [DISABLE_KEY]?: boolean;
};
const denied = { analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" };
const granted = { ...denied, analytics_storage: "granted" };
let configured = false;
let currentPage: string | undefined;
let currentContext: ReturnType<typeof pageContext> | undefined;
let memoryChoice: { choice: AnalyticsConsent; at: number } | undefined;

export function publicAnalyticsPage(path: string): boolean {
  return path === "/" || path === "/search";
}
function tagWindow(): TagWindow | undefined {
  return typeof window !== "undefined" && window.location.origin === SITE_ORIGIN
    ? window as TagWindow : undefined;
}
export function analyticsAvailable(): boolean {
  return !!tagWindow();
}
function validChoice(value: unknown): value is { choice: AnalyticsConsent; at: number } {
  if (!value || typeof value !== "object") return false;
  const entry = value as Record<string, unknown>;
  return (entry["choice"] === "granted" || entry["choice"] === "denied") &&
    typeof entry["at"] === "number" && Number.isFinite(entry["at"]) &&
    entry["at"] <= Date.now() && Date.now() - entry["at"] < MAX_AGE;
}
export function readAnalyticsConsent(): AnalyticsConsent | null {
  const w = tagWindow();
  if (!w) return null;
  try {
    const value: unknown = JSON.parse(w.localStorage.getItem(CONSENT_KEY) ?? "null");
    if (validChoice(value)) return value.choice;
  } catch { /* storage may be blocked */ }
  return validChoice(memoryChoice) ? memoryChoice.choice : null;
}
export function saveAnalyticsConsent(choice: AnalyticsConsent) {
  const w = tagWindow();
  if (!w) return;
  memoryChoice = { choice, at: Date.now() };
  try { w.localStorage.setItem(CONSENT_KEY, JSON.stringify(memoryChoice)); } catch { /* session only */ }
  if (choice === "denied") {
    // Stop subsequent GA measurement before notifying the already loaded tag.
    w[DISABLE_KEY] = true;
    w.gtag?.("consent", "update", denied);
    currentPage = undefined;
    // Clear only GA cookies belonging to this site, not provider or other cookies.
    try {
      for (const name of document.cookie.split(";").map(x => x.trim().split("=")[0])) {
        if (!name || !/^_ga(?:_[A-Z0-9]+)?$/i.test(name)) continue;
        for (const domain of ["", "; Domain=airportridefinder.com", "; Domain=www.airportridefinder.com"]) {
          document.cookie = name + "=; Max-Age=0; Path=/; Secure; SameSite=Lax" + domain;
        }
      }
    } catch { /* cookie access may be blocked */ }
  }
}
function safeReferrer(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.origin + "/";
  } catch { return ""; }
}
function pageContext(path: string, referrer: string) {
  return {
    page_location: SITE_ORIGIN + path,
    page_referrer: referrer,
    page_title: path === "/" ? "AirportRideFinder - Compare airport transfers" : "AirportRideFinder - Transfer search",
  };
}
export function syncAnalyticsPage(path: string) {
  const w = tagWindow();
  if (!w) return;
  if (!publicAnalyticsPage(path) || readAnalyticsConsent() !== "granted") {
    w[DISABLE_KEY] = true;
    currentPage = undefined;
    return;
  }
  if (currentPage === path && configured) return;
  try {
    const context = pageContext(path, currentPage ? SITE_ORIGIN + currentPage : safeReferrer(document.referrer));
    w[DISABLE_KEY] = false;
    if (!configured) {
      const layer = w.dataLayer ?? (w.dataLayer = []);
      w.gtag = function (..._args: unknown[]) { layer.push(arguments); };
      w.gtag("consent", "default", denied);
      w.gtag("consent", "update", granted);
      w.gtag("set", { ads_data_redaction: true, url_passthrough: false });
      w.gtag("js", new Date());
      w.gtag("config", MEASUREMENT_ID, {
        ...context,
        send_page_view: false,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
      const script = document.createElement("script");
      script.id = "arf-ga4";
      script.async = true;
      script.referrerPolicy = "no-referrer";
      script.src = "https://www.googletagmanager.com/gtag/js?id=" + MEASUREMENT_ID;
      script.onerror = () => { /* Analytics is optional; never interrupt searches. */ };
      document.head.appendChild(script);
      configured = true;
    } else {
      w.gtag?.("consent", "update", granted);
      w.gtag?.("config", MEASUREMENT_ID, { ...context, send_page_view: false, update: true });
    }
    currentPage = path;
    currentContext = context;
    w.gtag?.("set", context);
    w.gtag?.("event", "page_view", { ...context, send_to: MEASUREMENT_ID });
  } catch { /* Optional measurement must never interfere with the application. */ }
}

type SearchMetrics = { passengers: number; bags: number; currency: "EUR" | "GBP" | "USD" };
type ProviderMetrics = { provider: "transferise" | "alps2alps" | "gettransfer" | "intui"; vehicle_category: string; currency: string };
type OutcomeMetrics = { offer_count: number; provider_count: number; failed_provider_count: number };
type AnalyticsEvent =
  | { name: "transfer_search"; data: SearchMetrics }
  | { name: "transfer_results" | "transfer_no_results" | "transfer_search_error"; data: OutcomeMetrics }
  | { name: "provider_click"; data: ProviderMetrics }
  | { name: "filter_used"; data: { filter_type: "category" | "provider" | "price" | "passengers" | "bags" | "sort" | "multiple" } }
  | { name: "refresh_prices" };

// Explicitly select only enumerated and bounded fields; never forward search
// objects, location labels, provider IDs for locations, URLs or error messages.
const categories = ["economy_sedan", "standard_sedan", "comfort_sedan", "business_sedan", "executive", "minivan", "minibus", "unclassified"];
const count = (value: number, max: number) => Number.isSafeInteger(value) && value >= 0 && value <= max;
export function trackTransferEvent(event: AnalyticsEvent): boolean {
  const w = tagWindow();
  if (!w || w.location.pathname !== "/search" || readAnalyticsConsent() !== "granted") return false;
  try {
    let fields: Record<string, string | number> = {};
    switch (event.name) {
      case "transfer_search": {
        const { passengers, bags, currency } = event.data;
        if (!count(passengers, 16) || passengers === 0 || !count(bags, 16) || !["EUR", "GBP", "USD"].includes(currency)) return false;
        fields = { passengers, bags, search_currency: currency };
        break;
      }
      case "transfer_results":
      case "transfer_no_results":
      case "transfer_search_error": {
        const { offer_count, provider_count, failed_provider_count } = event.data;
        if (!count(offer_count, 100000) || !count(provider_count, 100) || !count(failed_provider_count, provider_count)) return false;
        fields = { offer_count, provider_count, failed_provider_count };
        break;
      }
      case "provider_click": {
        const { provider, vehicle_category, currency } = event.data;
        if (!["transferise", "alps2alps", "gettransfer", "intui"].includes(provider) || !categories.includes(vehicle_category) || !["EUR", "GBP", "USD"].includes(currency)) return false;
        fields = { provider, vehicle_category, search_currency: currency };
        break;
      }
      case "filter_used":
        if (!["category", "provider", "price", "passengers", "bags", "sort", "multiple"].includes(event.data.filter_type)) return false;
        fields = { filter_type: event.data.filter_type };
        break;
      case "refresh_prices": break;
      default: return false;
    }
    syncAnalyticsPage("/search");
    if (!configured || !currentContext || !w.gtag || w[DISABLE_KEY]) return false;
    w.gtag("event", event.name, { ...currentContext, ...fields, send_to: MEASUREMENT_ID });
    return true;
  } catch { return false; }
}
