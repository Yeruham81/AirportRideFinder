import type { CancellationPolicy, NormalizedTransferOffer } from "@/domain/types";
import type { IntuiGeoRequest } from "./request";

const record = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null;

function unsignedInt(v: unknown, min: number): number | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v >= min ? v : null;
  if (typeof v === "string" && /^(0|[1-9][0-9]{0,7})$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) && n >= min ? n : null;
  }
  return null;
}
const text = (v: unknown): string | null =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 200 ? v : null;

/**
 * The 05-Nov-2026 read-only diagnostic confirmed a response wrapper:
 * { status:"ok", response: { "<route-key>": { LocationInfo, travelling:[...] } } }.
 * Never use the dynamic key as a booking link or as an external identifier.
 */
export type IntuiEnvelopeFailure = "invalid_response_root"|"invalid_response_group"|"missing_travelling"|"ambiguous_travelling_groups"|"unexpected_provider_status"|"airport_identity_unverified";
type IntuiEnvelope = {kind:"ok";rows:unknown[]}|{kind:"error";reason:IntuiEnvelopeFailure};
export function inspectIntuiEnvelope(body:unknown):IntuiEnvelope {
  const root=record(body);
  if(!root)return {kind:"error",reason:"invalid_response_root"};
  const wrapper=record(root["response"]);
  if(wrapper){
    let rows:unknown[]|null=null;
    const groups=Object.values(wrapper);
    let locationOnly=groups.length>0;
    for(const raw of groups){
      const group=record(raw);
      if(!group)return {kind:"error",reason:"invalid_response_group"};
      const location=record(group["LocationInfo"]);
      if(!location||Object.keys(group).some(k=>k!=="LocationInfo"))locationOnly=false;
      // Never silently choose between two differently nested quote collections.
      if(location&&Object.hasOwn(location,"travelling"))return {kind:"error",reason:"invalid_response_group"};
      if(Object.hasOwn(group,"travelling")){
        if(!Array.isArray(group["travelling"]))return {kind:"error",reason:"invalid_response_group"};
        if(rows!==null)return {kind:"error",reason:"ambiguous_travelling_groups"};
        rows=group["travelling"];
      }else{
        // Bangkok's observed GEO envelope has location-only siblings with
        // additional metadata. Ignore unknown fields, never read prices or
        // URLs from them. Only the single top-level travelling array is used.
        if(!location)
          return {kind:"error",reason:"invalid_response_group"};
      }
    }
    if(rows!==null)return {kind:"ok",rows};
    // Observed successful GEO response: nonempty groups contain only
    // LocationInfo, with no vehicle arrays or other fields. No quotes were
    // returned for this request; this is not proof of unavailable inventory.
    if(root["status"]==="ok"&&locationOnly)return {kind:"ok",rows:[]};
    return {kind:"error",reason:"missing_travelling"};
  }
  // Legacy documented illustration; maintained for mock compatibility.
  const legacy=record(root["LocationInfo"])?.["travelling"];
  return Array.isArray(legacy)?{kind:"ok",rows:legacy}:{kind:"error",reason:"missing_travelling"};
}
type AirportMatch="match"|"different_airport"|"non_air_station"|"unknown";
function stationKind(location:Record<string,unknown>|null):"AIR"|"STN"|"BUS"|"PRT"|"unknown" {
  const value=location?.["StationType"];
  return value==="AIR"||value==="STN"||value==="BUS"||value==="PRT"?value:"unknown";
}
function airportMatch(location:Record<string,unknown>|null,expected:string|undefined):AirportMatch {
  if(!expected||! /^[A-Z]{3}$/.test(expected))return "unknown";
  const type=stationKind(location),code=location?.["StationCode"];
  if(type==="STN"||type==="BUS"||type==="PRT")return "non_air_station";
  if(type!=="AIR"||typeof code!=="string"||! /^[A-Z]{3}$/.test(code))return "unknown";
  return code===expected?"match":"different_airport";
}
export interface IntuiAirportGroupSelection {selectedGroup:number;totalGroups:number;rawRowCount:number}
/** Only disambiguate multi-array GEO replies using the independently resolved
 * airport. Never select by row count, price, order or destination centroid.
 * A second group for the same airport or an unidentified group remains ambiguous.
 */
export function selectIntuiAirportGroup(body:unknown,expectedAirportIata:string|undefined):{body:unknown;selection?:IntuiAirportGroupSelection}{
  const root=record(body),wrapper=record(root?.["response"]);
  if(root?.["status"]!=="ok"||!wrapper||!expectedAirportIata||! /^[A-Z]{3}$/.test(expectedAirportIata))return {body};
  const groups=Object.entries(wrapper);
  const priced:{key:string;group:Record<string,unknown>;index:number;match:AirportMatch;rows:unknown[]}[]=[];
  for(const [index,[key,raw]] of groups.entries()){
    const group=record(raw),location=record(group?.["LocationInfo"]);
    if(!group||!location||Object.hasOwn(location,"travelling"))return {body};
    if(!Object.hasOwn(group,"travelling"))continue;
    if(!Array.isArray(group["travelling"]))return {body};
    priced.push({key,group,index,match:airportMatch(location,expectedAirportIata),rows:group["travelling"]});
  }
  if(priced.length<2)return {body};
  const matching=priced.filter(g=>g.match==="match");
  if(matching.length!==1||priced.some(g=>g.match==="unknown"))return {body};
  const selected=matching[0]!;
  return {body:{...root,response:Object.fromEntries([[selected.key,selected.group]])},
    selection:{selectedGroup:selected.index+1,totalGroups:groups.length,rawRowCount:selected.rows.length}};
}
/** IG explicitly names a transport hub. Require the one accepted priced
 * group to identify that same airport before emitting any offers. */
export function hasVerifiedIntuiAirportGroup(body:unknown,expectedAirportIata:string|undefined):boolean {
  const wrapper=record(record(body)?.["response"]);
  if(!wrapper)return false;
  const priced=Object.values(wrapper).map(record).filter(g=>Array.isArray(g?.["travelling"]));
  return priced.length===1&&airportMatch(record(priced[0]?.["LocationInfo"]),expectedAirportIata)==="match";
}
// Public comparison does not use the experimental multi-group selector.
// Only the known wrapper is accepted, with no conflicting explicit airport.
export function inspectIntuiComparisonEnvelope(body:unknown,expectedAirportIata?:string):IntuiEnvelope {
  const root=record(body),wrapper=record(root?.["response"]);
  if(!wrapper)return {kind:"error",reason:"invalid_response_root"};
  const envelope=inspectIntuiEnvelope(body);
  if(envelope.kind==="error")return envelope;
  for(const raw of Object.values(wrapper)){
    const group=record(raw);
    if(!Array.isArray(group?.["travelling"]))continue;
    const location=record(group?.["LocationInfo"]);
    if(!location)return {kind:"error",reason:"invalid_response_group"};
    const match=airportMatch(location,expectedAirportIata);
    if(match==="different_airport"||match==="non_air_station")return {kind:"error",reason:"airport_identity_unverified"};
  }
  return envelope;
}
function centerDistanceKm(location:Record<string,unknown>|null,query:IntuiGeoRequest|undefined):number|null {
  if(!query||!location)return null;
  const coordinate=(v:unknown,max:number):number|null=>{
    const n=typeof v==="number"?v:typeof v==="string"&&/^-?\d+(?:\.\d+)?$/.test(v)?Number(v):NaN;
    return Number.isFinite(n)&&Math.abs(n)<=max?n:null;
  };
  const lat=coordinate(location["ResortCenterLatitude"],90),lng=coordinate(location["ResortCenterLongitude"],180);
  if(lat===null||lng===null)return null;
  const rad=Math.PI/180,dy=(lat-query.gpsLatEnd)*rad,dx=(lng-query.gpsLngEnd)*rad;
  const a=Math.sin(dy/2)**2+Math.cos(lat*rad)*Math.cos(query.gpsLatEnd*rad)*Math.sin(dx/2)**2;
  const km=6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,a))));
  return Number.isFinite(km)?Math.round(km*10)/10:null;
}
// Private diagnostic only: fixed schema, bounded group count, no dynamic
// keys, values, route identifiers, URLs, coordinates or credentials.
type JsonShape = "missing"|"null"|"array"|"object"|"string"|"number"|"boolean"|"other";
function jsonShape(v:unknown):JsonShape {
  if(v===undefined)return "missing";
  if(v===null)return "null";
  if(Array.isArray(v))return "array";
  switch(typeof v){case "object":return "object";case "string":return "string";case "number":return "number";case "boolean":return "boolean";default:return "other";}
}
function indexedObject(v:unknown):boolean {
  const obj=record(v);
  if(!obj)return false;
  const keys=Object.keys(obj);
  return keys.length>0&&keys.every(k=>/^(0|[1-9]\d{0,8})$/.test(k));
}
export function summarizeIntuiResponseShape(body:unknown,expectedAirportIata?:string,query?:IntuiGeoRequest){
  const root=record(body);
  const wrapper=root?.["response"];
  const groups=record(wrapper)?Object.values(record(wrapper)!):Array.isArray(wrapper)?wrapper:[];
  return {
    rootType:jsonShape(body),responseType:jsonShape(wrapper),groupCount:groups.length,
    rootLocationInfoType:jsonShape(root?.["LocationInfo"]),
    groups:groups.slice(0,20).map(raw=>{
      const group=record(raw);
      const travelling=group?.["travelling"];
      const location=group?.["LocationInfo"];
      return {type:jsonShape(raw),fieldCount:group?Object.keys(group).length:0,
        locationInfoType:jsonShape(location),stationType:stationKind(record(location)),airportMatch:airportMatch(record(location),expectedAirportIata),destinationCenterDistanceKm:centerDistanceKm(record(location),query),travellingType:jsonShape(travelling),
        travellingCount:Array.isArray(travelling)?travelling.length:record(travelling)?Object.keys(record(travelling)!).length:0,
        travellingIndexedObject:indexedObject(travelling),
        nestedTravellingType:jsonShape(record(location)?.["travelling"]),
        otherFieldCount:group?Object.keys(group).filter(k=>k!=="LocationInfo"&&k!=="travelling").length:0,
        groupIndexedObject:indexedObject(raw)};
    })
  };
}
export type IntuiResponseShape=ReturnType<typeof summarizeIntuiResponseShape>;
export function findIntuiTravelling(body:unknown):unknown[]|null {
  const checked=inspectIntuiEnvelope(body);
  return checked.kind==="ok"?checked.rows:null;
}

export interface IntuiVehicleDiagnostic {
  maxPassengers: number;
  maxLuggage: number;
  vehicleType: string | null;
  bodyType: string | null;
  vehicleClass: string | null;
  cancellation: CancellationPolicy;
  meetAndGreet: boolean | null;
  /** Only the JSON shape was confirmed, not taxes, pricing rules, or attribution. */
  requestedCurrencyPriceType: "number" | "missing_or_invalid";
  priceStatus: "unverified_contract";
  trackingEnabled: false;
}

export type IntuiParseResult =
  | { status: "authorization_error" | "wrong_params" | "malformed_response" }
  | { status: "no_offers"; offers: NormalizedTransferOffer[]; diagnostics: IntuiVehicleDiagnostic[] }
  | { status: "unverified_price_contract"; offers: NormalizedTransferOffer[]; diagnostics: IntuiVehicleDiagnostic[]; omittedCount: number };

/**
 * Safe metadata-only parser.
 *
 * Verified in a ONE-SHOT, READ-ONLY diagnostic: 102 candidate entries under
 * response.<dynamic-key>.travelling, info.maxpax and free_cancellation encoded
 * as strings, and pricing.allprice.USD a JSON number. Neither the total/fees
 * semantics nor booking/affiliate links have been verified. No offer emitted.
 */
export function parseIntuiResponse(body: unknown, request: IntuiGeoRequest): IntuiParseResult {
  if (request.currency !== "USD" && request.currency !== "EUR") return { status: "malformed_response" };
  const root = record(body);
  if (root?.["status"] === "authorization_error") return { status: "authorization_error" };
  if (root?.["status"] === "wrong_params") return { status: "wrong_params" };
  if (root?.["status"] !== "ok") return { status: "malformed_response" };

  const travelling = findIntuiTravelling(root);
  if (!travelling) return { status: "malformed_response" };
  if (travelling.length === 0) return { status: "no_offers", offers: [], diagnostics: [] };

  const diagnostics: IntuiVehicleDiagnostic[] = [];
  for (const raw of travelling) {
    const entry = record(raw);
    const info = record(entry?.["info"]);
    if (!info) continue;
    const maxPassengers = unsignedInt(info["maxpax"], 1);
    const maxLuggage = unsignedInt(info["luggage"], 0);
    if (maxPassengers === null || maxLuggage === null) continue;
    const cancellationHours = unsignedInt(info["free_cancellation"], 0);
    const additional = record(entry?.["additional"]);
    const price = record(record(entry?.["pricing"])?.["allprice"])?.[request.currency];
    const hasNumericPrice = typeof price === "number" && Number.isFinite(price) && price > 0;

    diagnostics.push({
      maxPassengers, maxLuggage,
      vehicleType: text(info["vehicle_type"]),
      bodyType: text(info["type_vehicle"]),
      vehicleClass: text(info["vehicle_class"]),
      cancellation: cancellationHours !== null && cancellationHours > 0
        ? { kind: "free_until", hoursBefore: cancellationHours }
        : { kind: "unknown" },
      meetAndGreet: additional?.["meet_greet"] === 1 ? true
        : additional?.["meet_greet"] === 0 ? false : null,
      requestedCurrencyPriceType: hasNumericPrice ? "number" : "missing_or_invalid",
      priceStatus: "unverified_contract",
      trackingEnabled: false,
    });
  }

  return {
    status: "unverified_price_contract", offers: [],
    diagnostics, omittedCount: travelling.length,
  };
}
