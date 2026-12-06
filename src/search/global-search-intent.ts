import type { LiveSearchParams } from "./live-validation";
import type { LiveLocation,LiveSearchRequest } from "@/domain/live";
import type { GlobalComparisonInput } from "./global-comparison.types";
// Browser-only, single pending intent. No session/local storage, history state,
// raw location URL, prefetch or quote cache. A copied or reloaded URL cannot
// cause supplier requests. This is a UX guard, not server authentication.
const PREFIX="private-";
const TTL=120_000;
let pending:{id:string;params:LiveSearchParams;expires:number}|null=null;
export const isPrivateSearch=(id:string|undefined)=>!!id&&id.startsWith(PREFIX);
export const isGlobalSelectionId=(id:string|undefined)=>!!id&&(/^(?:ourairports|geoapify)\|/.test(id));
export function commitGlobalSearch(params:LiveSearchParams):LiveSearchParams {
  if(typeof window==="undefined")throw new Error("Browser search required");
  const id=PREFIX+crypto.randomUUID();
  pending={id,params:{...params,r:id},expires:Date.now()+TTL};
  return {r:id};
}
export function peekGlobalSearch(id:string|undefined):LiveSearchParams|null {
  if(typeof window==="undefined"||!pending)return null;
  if(Date.now()>=pending.expires){pending=null;return null;}
  return id===pending.id?{...pending.params}:null;
}
export function takeGlobalSearch(id:string|undefined):LiveSearchParams|null {
  const params=peekGlobalSearch(id);
  if(params)pending=null;
  return params;
}
function identity(p:LiveLocation){
  if(!p.global||!isGlobalSelectionId(p.id))return null;
  return {id:p.id,query:p.searchQuery,mode:p.global.mode??"autocomplete" as const,
    ...(p.global.countryBias?{countryBias:p.global.countryBias}:{})};
}
export function comparisonInput(request:LiveSearchRequest):GlobalComparisonInput|null{
  const from=identity(request.from),to=identity(request.to);
  if(!from||!to)return null;
  const {date,time,timeZone,adults,children,infants,childSeats,boosters,luggage,skiBags,currency}=request;
  return {from,to,date,time,pickupTimeZone:timeZone,adults,children,infants,childSeats,boosters,luggage,skiBags,currency};
}
