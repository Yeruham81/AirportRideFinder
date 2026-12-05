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
    w.gtag?.("event", "page_view", { ...context, send_to: MEASUREMENT_ID });
  } catch { /* Optional measurement must never interfere with the application. */ }
}
