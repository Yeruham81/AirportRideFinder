// The snapshot is referenced only by server-side code, never shipped with the form.
import data from "@/data/airport-catalog.json";
import { createAirportCatalog } from "./airport-catalog";

let catalogue: ReturnType<typeof createAirportCatalog> | undefined;
export function getAirportCatalog() {
  return catalogue ??= createAirportCatalog(data.rows);
}
