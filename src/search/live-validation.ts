import { isPastPickup, isValidDateString, isValidTimeString } from "@/domain/time";
import type { LiveLocation, LiveSearchRequest } from "@/domain/live";
import { validTransferisePickupZone } from "@/providers/transferise/locations";

export interface LiveSearchParams {
  from?: string | undefined;
  to?: string | undefined;
  fromq?: string | undefined;
  toq?: string | undefined;
  frommode?: string | undefined;
  tomode?: string | undefined;
  frombias?: string | undefined;
  tobias?: string | undefined;
  date?: string | undefined;
  time?: string | undefined;
  tz?: string | undefined;
  pax?: number | undefined;
  bags?: number | undefined;
  children?: number | undefined;
  infants?: number | undefined;
  seats?: number | undefined;
  boosters?: number | undefined;
  skis?: number | undefined;
  currency?: string | undefined;
  cat?: string | undefined;
  sort?: string | undefined;
  provider?: string | undefined;
  min?: string | undefined;
  max?: string | undefined;
  minpax?: number | undefined;
  minbags?: number | undefined;
  r?: string | undefined;
  // Legacy links may contain these. They never enable mock behavior.
  cxl?: string | undefined;
  demoFail?: string | undefined;
}
const strings = [
  "from",
  "to",
  "fromq",
  "toq",
  "frommode",
  "tomode",
  "frombias",
  "tobias",
  "date",
  "time",
  "tz",
  "currency",
  "cat",
  "sort",
  "provider",
  "min",
  "max",
  "r",
] as const;
const numbers = [
  "pax",
  "bags",
  "children",
  "infants",
  "seats",
  "boosters",
  "skis",
  "minpax",
  "minbags",
] as const;
export function parseLiveSearchParams(raw: Record<string, unknown>): LiveSearchParams {
  const parsed: LiveSearchParams = {};
  for (const name of strings) {
    const value = raw[name];
    if (
      typeof value === "string" &&
      value.length <= ((name === "from" || name === "to") && value.startsWith("geoapify|") ? 524 : 160) &&
      value.length > 0 &&
      ![...value].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
    )
      parsed[name] = value;
  }
  for (const name of numbers) {
    const value = raw[name];
    if (
      (typeof value === "number" || (typeof value === "string" && /^\d{1,3}$/.test(value))) &&
      Number.isSafeInteger(Number(value))
    )
      parsed[name] = Number(value);
  }
  return parsed;
}

export function parseLiveLocationId(id: string | undefined) {
  const match = /^(transferise|alps2alps)\|(.{1,110})$/.exec(id ?? "");
  return match ? { provider: match[1] as "transferise" | "alps2alps", id: match[2]! } : null;
}

export function liveSearchKey(params: LiveSearchParams): string {
  return [
    params.from,
    params.to,
    params.fromq,
    params.toq,
    params.frommode,
    params.tomode,
    params.frombias,
    params.tobias,
    params.date,
    params.time,
    params.tz,
    params.pax,
    params.bags,
    params.children,
    params.infants,
    params.seats,
    params.boosters,
    params.skis,
    params.currency,
    params.r,
  ].join("|");
}

export function liveSearchParams(request: LiveSearchRequest): LiveSearchParams {
  return {
    from: request.from.id,
    to: request.to.id,
    fromq: request.from.searchQuery,
    toq: request.to.searchQuery,
    ...(request.from.global?.mode ? { frommode: request.from.global.mode } : {}),
    ...(request.to.global?.mode ? { tomode: request.to.global.mode } : {}),
    ...(request.from.global?.countryBias ? { frombias: request.from.global.countryBias } : {}),
    ...(request.to.global?.countryBias ? { tobias: request.to.global.countryBias } : {}),
    date: request.date,
    time: request.time,
    tz: request.timeZone,
    pax: request.adults,
    children: request.children,
    infants: request.infants,
    seats: request.childSeats,
    boosters: request.boosters,
    bags: request.luggage,
    skis: request.skiBags,
    currency: request.currency,
    r: crypto.randomUUID(),
  };
}

export function buildLiveRequest(
  p: LiveSearchParams,
  from: LiveLocation,
  to: LiveLocation,
  now = new Date(),
): { kind: "ok"; request: LiveSearchRequest } | { kind: "invalid"; message: string } {
  const invalid = (message: string) => ({ kind: "invalid" as const, message });
  const adults = p.pax ?? 2,
    children = p.children ?? 0,
    infants = p.infants ?? 0;
  const childSeats = p.seats ?? 0,
    boosters = p.boosters ?? 0,
    luggage = p.bags ?? 2,
    skiBags = p.skis ?? 0;
  if (
    from.id !== p.from ||
    to.id !== p.to ||
    from.id === to.id ||
    Object.entries(from.refs).some(
      ([provider, ref]) => to.refs[provider as keyof typeof to.refs]?.id === ref?.id,
    )
  )
    return invalid("Choose two different locations from the suggestions.");
  if (!p.date || !isValidDateString(p.date) || !p.time || !isValidTimeString(p.time))
    return invalid("Choose a valid pickup date and local time.");
  const zone = from.timeZone ?? p.tz;
  if (!zone || !validTransferisePickupZone(zone) || (from.timeZone && p.tz !== from.timeZone))
    return invalid("Unable to determine the local time at your pickup location. Please select it again.");
  if (
    isPastPickup(p.date, p.time, zone, now) ||
    Date.parse(`${p.date}T00:00:00Z`) - now.getTime() > 366 * 86400_000
  )
    return invalid("Choose a future pickup within the next year.");
  if (
    ![adults, children, infants, childSeats, boosters, luggage, skiBags].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 16,
    ) ||
    adults < 1 ||
    adults + children + infants > 16 ||
    childSeats + boosters > children + infants
  )
    return invalid("Enter 1–16 travellers in total and check the child-seat and baggage counts.");
  const currency = p.currency ?? "EUR";
  if (currency !== "EUR" && currency !== "GBP" && currency !== "USD")
    return invalid("Choose EUR, GBP or USD.");
  return {
    kind: "ok",
    request: {
      from,
      to,
      date: p.date,
      time: p.time,
      timeZone: zone,
      adults,
      children,
      infants,
      childSeats,
      boosters,
      luggage,
      skiBags,
      currency,
    },
  };
}
