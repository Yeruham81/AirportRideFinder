// Only safe navigation methods on the exact managed production apex.
// Assign path/query to a fixed URL, never resolve an attacker-supplied path
// as a relative URL (//evil.example would change the destination).
export function managedCanonicalLocation(request: Request, managed: boolean): string | null {
  if (!managed || (request.method !== "GET" && request.method !== "HEAD")) return null;
  const source = new URL(request.url);
  if (source.hostname !== "airportridefinder.com") return null;
  if (source.pathname === "/_serverFn" || source.pathname.startsWith("/_serverFn/")) return null;
  const target = new URL("https://www.airportridefinder.com/");
  target.pathname = source.pathname;
  target.search = source.search;
  return target.href;
}
