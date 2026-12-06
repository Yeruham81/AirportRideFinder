import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TransferiseLocationAutocomplete } from "@/components/transferise/TransferiseLocationAutocomplete";
import type { LiveLocation } from "@/domain/live";
import { useState } from "react";
import { preferLocationCountry } from "@/search/global-location-ui";
import { createAirportCatalog } from "@/search/airport-catalog";
import snapshot from "@/data/airport-catalog.json";

const airport: LiveLocation = { id: "ourairports|1", name: "Heathrow Airport", label: "Heathrow Airport (LHR)", kind: "airport", iata: "LHR", country: "GB", timeZone: null, searchQuery: "LHR", refs: {}, global: { source:"ourairports",countryCode:"gb",coords:{lat:51.47,lng:-0.45},precision:"airport_reference" } };
const hotel: LiveLocation = { ...airport, id:"geoapify|hotel", name:"Example Hotel",label:"Example Hotel, London",kind:"hotel",iata:null };
type Result = {kind:"ok";places:LiveLocation[]};
function Harness({early,search,fallback}:{early:(q:string)=>Promise<Result>;search:(q:string)=>Promise<Result>;fallback:(q:string)=>Promise<Result>}) {
  const [selected,setSelected] = useState<LiveLocation|null>(null);
  return <TransferiseLocationAutocomplete<LiveLocation> label="Pickup" selected={selected} onSelected={setSelected} search={search} earlySearch={early} fallbackSearch={fallback} minCharacters={2} diagnostics={false} />;
}
beforeEach(()=>vi.useFakeTimers());
afterEach(()=>{cleanup();vi.useRealTimers();});
async function tick(){await act(async()=>{await vi.advanceTimersByTimeAsync(400);});}
describe("Global autocomplete preview",()=>{
  it("shows local airport before slow remote reply, and ignores old responses",async()=>{
    let resolveOld!: (r:Result)=>void;
    const old = new Promise<Result>(resolve=>{resolveOld=resolve;});
    const search = vi.fn<(q:string)=>Promise<Result>>().mockReturnValueOnce(old).mockResolvedValue({kind:"ok",places:[hotel]});
    const early = vi.fn<(q:string)=>Promise<Result>>().mockResolvedValueOnce({kind:"ok",places:[airport]}).mockResolvedValue({kind:"ok",places:[]});
    render(<Harness early={early} search={search} fallback={search}/>);
    const input=screen.getByRole("combobox");
    fireEvent.focus(input);fireEvent.change(input,{target:{value:"LHR"}});await tick();
    const option=screen.getByRole("option",{name:/Heathrow Airport/});
    expect(option.textContent?.match(/Heathrow Airport/g)).toHaveLength(1);
    expect(option.textContent?.match(/LHR/g)).toHaveLength(1);
    fireEvent.change(input,{target:{value:"Example Hotel"}});await tick();
    await act(async()=>{resolveOld({kind:"ok",places:[airport]});await Promise.resolve();});
    expect(screen.queryByRole("option",{name:/Heathrow Airport/})).not.toBeInTheDocument();
    expect(screen.getByRole("option",{name:/Example Hotel/})).toBeInTheDocument();
  });
  it("keeps an independently resolved airport visible after a large remote response",async()=>{
    const many=Array.from({length:35},(_,i)=>({...hotel,id:"geoapify|"+i,name:"Place "+i,label:"Place "+i}));
    const early=vi.fn(async()=>({kind:"ok" as const,places:[airport]}));
    const search=vi.fn(async()=>({kind:"ok" as const,places:many}));
    render(<Harness early={early} search={search} fallback={search}/>);
    const input=screen.getByRole("combobox");
    fireEvent.focus(input);fireEvent.change(input,{target:{value:"LHR"}});await tick();
    expect(screen.getByRole("option",{name:/Heathrow Airport/})).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(30);
  });
  it("uses forward geocoding only on explicit action",async()=>{
    const search=vi.fn(async()=>({kind:"ok" as const,places:[]}));
    const fallback=vi.fn(async()=>({kind:"ok" as const,places:[hotel]}));
    render(<Harness early={search} search={search} fallback={fallback}/>);
    const input=screen.getByRole("combobox");
    fireEvent.focus(input);fireEvent.change(input,{target:{value:"Example Hotel"}});await tick();
    expect(fallback).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button",{name:"More results"}));await tick();
    expect(fallback).toHaveBeenCalledWith("Example Hotel");
    expect(screen.getByRole("option",{name:/Example Hotel/})).toBeInTheDocument();
  });
  it("prioritizes the pickup country without dropping international destinations",()=>{
    const us={...hotel,id:"geoapify|us",global:{...airport.global!,countryCode:"us"}};
    const uk={...hotel,id:"geoapify|uk",global:{...airport.global!,countryCode:"gb"}};
    expect(preferLocationCountry([us,uk],"gb").map(p=>p.id)).toEqual([uk.id,us.id]);
    expect(preferLocationCountry([us,uk]).map(p=>p.id)).toEqual([us.id,uk.id]);
  });
  it("validates the committed full dataset and matches benchmark IATA codes",()=>{
    const c=createAirportCatalog(snapshot.rows);
    expect(snapshot.rows).toHaveLength(8925);
    for(const code of ["LHR","BKK","HND","JFK","CPT","GVA","AYT","CUZ","KTM","OOL","TLV"])
      expect(c.search(code)[0]?.iata).toBe(code);
  });
});
