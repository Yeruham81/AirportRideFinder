import type { GlobalLocation, GlobalLocationKind } from "@/domain/global-location";

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;
function text(v: unknown, limit: number, secret?: string): string | null {
  return typeof v === "string" && v.trim().length > 0 && v.length <= limit &&
    !/[\u0000-\u001f\u007f]/.test(v) && (!secret || !v.includes(secret)) ? v.trim() : null;
}
function classify(type: string | null, category: string | null, house: string | null): GlobalLocationKind {
  if (category === "airport" || category?.startsWith("airport.")) return "airport";
  if (category === "accommodation.hotel" || category?.startsWith("accommodation.hotel.")) return "hotel";
  if (category === "public_transport.train" || category?.startsWith("public_transport.train.")) return "station";
  if (type === "city") return "city";
  if (type === "building" && house) return "address";
  // Explicit place categories, not inferred from a name such as "Square".
  // Do not promote broad administrative results to a point.
  if ((type === "amenity" || type === "building" || type === "unknown") &&
      category && /^(?:tourism\.(?:attraction|sights)|heritage|entertainment|commercial|catering|leisure|religion)(?:\.|$)/.test(category)) return "poi";
  if (type && ["country", "state", "county", "district", "suburb", "postcode", "street"].includes(type)) return "area";
  if (type === "amenity") return "poi";
  return "unknown";
}
export function parseGeoapifyResults(body: unknown, secret?: string): GlobalLocation[] | null {
  const rows = record(body)?.["results"];
  if (!Array.isArray(rows) || rows.length > 100) return null;
  const result = new Map<string, GlobalLocation>();
  for (const raw of rows) {
    const row = record(raw);
    if (!row) continue;
    const placeId = text(row["place_id"], 512, secret);
    const label = text(row["formatted"], 400, secret);
    const code = text(row["country_code"], 2, secret)?.toLowerCase();
    const lat = row["lat"], lng = row["lon"];
    if (!placeId || !label || !code || !/^[a-z]{2}$/.test(code) ||
      typeof lat !== "number" || typeof lng !== "number" || !Number.isFinite(lat) || !Number.isFinite(lng) ||
      Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) continue;
    const type = text(row["result_type"], 80, secret);
    const category = text(row["category"], 120, secret);
    const name = text(row["name"], 200, secret) ?? label;
    const kind = classify(type, category, text(row["housenumber"], 40, secret));
    let timeZone = text(record(row["timezone"])?.["name"], 80, secret);
    if (timeZone) {
      try { new Intl.DateTimeFormat("en", { timeZone }); }
      catch { timeZone = null; }
    }
    const id = "geoapify|" + placeId;
    if (result.has(id)) continue;
    result.set(id, {
      id, name, label, countryCode: code, country: text(row["country"], 100, secret),
      city: text(row["city"], 120, secret), coords: { lat, lng }, timeZone, kind,
      precision: ["city", "area"].includes(kind) ? "area" : ["airport", "hotel", "station", "address", "poi"].includes(kind) ? "point" : "unknown",
      category, resultType: type, source: "geoapify",
      attribution: text(record(row["datasource"])?.["attribution"], 200, secret),
    });
  }
  return [...result.values()].slice(0, 8);
}
