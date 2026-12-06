import { CarFront, Car, Bus, BusFront, Truck, Crown } from "lucide-react";
import type { VehicleCategory } from "@/domain/types";
export const shortCategory:Record<VehicleCategory,string>={
 economy_sedan:"Economy",standard_sedan:"Standard",comfort_sedan:"Comfort",business_sedan:"Business",executive:"Executive",minivan:"Minivan",minibus:"Minibus",unclassified:"Other"
};
export const providerStyle={
 transferise:"border-l-blue-500 bg-blue-50 text-blue-800",
 alps2alps:"border-l-emerald-500 bg-emerald-50 text-emerald-800",
 intui:"border-l-violet-500 bg-violet-50 text-violet-800",
 gettransfer:"border-l-amber-500 bg-amber-50 text-amber-900",
} as const;
export function VehicleIcon({category,label=""}:{category:VehicleCategory;label?:string}){
 const s=label.toLowerCase();
 const kind=/\b(?:coach|bus)\b/.test(s)&&!/\bminibus\b/.test(s)?"bus":/\b(?:suv|4x4)\b/.test(s)?"suv":/\b(?:limousine|limo)\b/.test(s)?"executive":category;
 const Glyph=kind==="bus"?Bus:kind==="suv"?Truck:kind==="minibus"?BusFront:kind==="minivan"?Truck:kind==="executive"?Crown:kind==="business_sedan"||kind==="comfort_sedan"?Car:CarFront;
 return <Glyph data-vehicle-icon={kind} className="size-6" aria-hidden/>;
}
export const bookingClass="inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
