import type { ResolvedGlobalRecord } from "@/search/global-record.server";
import type { GlobalLocation } from "@/domain/global-location";
import type { CatalogAirport } from "@/search/airport-catalog";
import type { RouteInfoQuery, RouteInfoDiagnostics } from "./route-info";
import type { Money } from "@/domain/money";
import { getUnambiguousLocalInstant } from "./preview-query";

export type GlobalQuoteInput = {
  date: string; time: string; adults: number; children: number; infants: number;
  childSeats: number; boosters: number; luggage: number; skiBags: number;
  currency: "EUR" | "GBP" | "USD";
};
type Point = { lat: number; lng: number };
function validPoint(p: Point): boolean {
  return Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180 && !(p.lat === 0 && p.lng === 0);
}
function km(a: Point, b: Point): number {
  const r = Math.PI / 180;
  const d = Math.sin((a.lat - b.lat) * r / 2) ** 2 +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((a.lng - b.lng) * r / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0,d))));
}
const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
export function matchAirportTimeZone(airport: CatalogAirport, candidates: readonly GlobalLocation[]): string | null {
  // Exact name, explicit airport type, same country and nearby reference point.
  // Hotels, approximate city matches and ambiguous results never supply a zone.
  const matches = candidates.filter(p => p.kind === "airport" && p.countryCode === airport.countryCode &&
    fold(p.name) === fold(airport.name) && p.timeZone && validPoint(p.coords) && km(airport.coords,p.coords) <= 5);
  return matches.length === 1 ? matches[0]!.timeZone : null;
}
function allowedRecord(r: ResolvedGlobalRecord): r is Exclude<ResolvedGlobalRecord,{kind:"error"}> {
  if (r.kind === "error" || !validPoint(r.place.coords)) return false;
  if (r.kind === "airport") return true;
  // This is a diagnostic route price, not a confirmed pickup address.
  return r.place.precision === "point" || (r.place.kind === "city" && r.place.precision === "area");
}
export function buildGlobalGetTransferQuery(
  input: GlobalQuoteInput, from: ResolvedGlobalRecord, to: ResolvedGlobalRecord,
  verifiedAirportZone: string | null, now = new Date(),
): RouteInfoQuery | null {
  if (!allowedRecord(from) || !allowedRecord(to) || from.place.id === to.place.id ||
      km(from.place.coords,to.place.coords) < 0.05) return null;
  const counts = [input.adults,input.children,input.infants,input.childSeats,input.boosters,input.luggage,input.skiBags];
  const pax = input.adults + input.children + input.infants;
  if (!counts.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 16) ||
      input.adults < 1 || pax > 16 || input.childSeats + input.boosters > input.children + input.infants ||
      input.childSeats || input.boosters || input.skiBags || !["EUR","GBP","USD"].includes(input.currency)) return null;
  const zone = from.kind === "airport" ? verifiedAirportZone : from.place.timeZone;
  if (!zone) return null;
  try {
    const local = getUnambiguousLocalInstant(input.date,input.time,zone);
    if (!local) return null;
    const lead = local.instant.getTime() - now.getTime();
    if (lead < 6 * 3600_000 || lead > 366 * 86400_000) return null;
    return { from: from.place.coords, to: to.place.coords, pax, dateTo: local.dateTo, currency: input.currency, distanceUnit:"km" };
  } catch { return null; }
}
const categories = new Set(["economy","comfort","business","premium","limousine","suv","van","minibus","bus"]);
export type GlobalGetTransferPrice = { type: string; price: Money; actionable: false; luggageVerified: false; bookingUrl: null };
export function globalGetTransferPrices(data: RouteInfoDiagnostics, currency: string): GlobalGetTransferPrice[] {
  if (data.success !== true) return [];
  return data.prices.flatMap(p => {
    const price = p.bookNow?.amount;
    if (!categories.has(p.type) || !p.bookable || !price || price.currency !== currency || price.minor <= 0) return [];
    return [{type:p.type,price,actionable:false as const,luggageVerified:false as const,bookingUrl:null}];
  });
}
