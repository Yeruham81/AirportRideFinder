import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import type {LiveLocation} from "@/domain/live";
import {formatMoney} from "@/domain/money";
import {TransferiseLocationAutocomplete} from "@/components/transferise/TransferiseLocationAutocomplete";
import {airportPreview,geoapifyPreview,preferLocationCountry} from "@/search/global-location-ui";
import {PARTNER_LINKS} from "@/providers/affiliate-links";
import {getManagedGlobalDiagnosticStatus,searchPrivateGlobalLocations,searchGlobalIntuiDiagnostic,searchPrivateGetTransferStartingPrices,unlockIntuiPreview,lockIntuiPreview} from "@/search/intui-preview.functions";

type Status=Awaited<ReturnType<typeof getManagedGlobalDiagnosticStatus>>;
type IntuiResult=Awaited<ReturnType<typeof searchGlobalIntuiDiagnostic>>;
type GTResult=Awaited<ReturnType<typeof searchPrivateGetTransferStartingPrices>>;
const field="mt-1 block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm";
function identity(p:LiveLocation){
  return {id:p.id,query:p.searchQuery,mode:p.global?.mode??"autocomplete" as const,...(p.global?.countryBias?{countryBias:p.global.countryBias}:{})};
}
async function locations(query:string,mode:"autocomplete"|"forward",countryBias?:string){
  const r=await searchPrivateGlobalLocations({data:{query,mode,...(countryBias?{countryBias}:{})}});
  return r.kind==="ok"?{kind:"ok" as const,places:preferLocationCountry([...r.airports.map(a=>airportPreview(a,query)),...r.places.map(p=>geoapifyPreview(p,query,mode,countryBias))],countryBias)}:r;
}
// Authenticated, explicit operator requests only; no automatic quote requests
// when the page loads, the route changes, or filters change.
export function GlobalSupplierDiagnostic(){
  const [status,setStatus]=useState<Status|null>(null);
  const [password,setPassword]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [from,setFrom]=useState<LiveLocation|null>(null);
  const [to,setTo]=useState<LiveLocation|null>(null);
  const [date,setDate]=useState("");
  const [time,setTime]=useState("14:00");
  const [adults,setAdults]=useState(2);
  const [luggage,setLuggage]=useState(2);
  const [currency,setCurrency]=useState<"EUR"|"USD">("EUR");
  const [intui,setIntui]=useState<IntuiResult|null>(null);
  const [intuiMode,setIntuiMode]=useState<"GEO"|"IG">("GEO");
  const [gt,setGT]=useState<GTResult|null>(null);
  const [clock,setClock]=useState(Date.now());
  const generation=useRef(0);
  const search=useCallback((q:string)=>locations(q,"autocomplete"),[]);
  const fallback=useCallback((q:string)=>locations(q,"forward"),[]);
  const destinationBias=from?.global?.countryCode;
  const destinationSearch=useCallback((q:string)=>locations(q,"autocomplete",destinationBias),[destinationBias]);
  const destinationFallback=useCallback((q:string)=>locations(q,"forward",destinationBias),[destinationBias]);
  const clear=()=>{generation.current++;setIntui(null);setGT(null);setMessage("");};
  useEffect(()=>{let active=true;void getManagedGlobalDiagnosticStatus().then(r=>{if(active)setStatus(r);}).catch(()=>{});return()=>{active=false;};},[]);
  useEffect(()=>{const timer=setInterval(()=>setClock(Date.now()),30000);return()=>clearInterval(timer);},[]);
  async function login(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;setBusy(true);setMessage("");
    try{const r=await unlockIntuiPreview({data:{password}});setPassword("");
      if(r.kind==="authenticated")setStatus(await getManagedGlobalDiagnosticStatus());
      else setMessage("Access denied or request limit reached.");
    }catch{setMessage("Sign-in unavailable.");}finally{setBusy(false);}
  }
  async function logout(){
    if(busy)return;clear();setBusy(true);
    try{await lockIntuiPreview();setStatus(await getManagedGlobalDiagnosticStatus());}
    catch{setStatus(null);}finally{setBusy(false);}
  }
  async function run(provider:"intui"|"gettransfer",requestMode:"GEO"|"IG"="GEO"){
    if(busy||!from||!to||from.id===to.id||!date||!time||status?.kind!=="authenticated")return;
    const id=++generation.current;setBusy(true);setMessage("");
    if(provider==="intui"){setIntui(null);setIntuiMode(requestMode);}else setGT(null);
    const data={from:identity(from),to:identity(to),date,time,adults,children:0,infants:0,childSeats:0,boosters:0,luggage,skiBags:0,currency};
    try{
      if(provider==="intui"){
        const r=await searchGlobalIntuiDiagnostic({data:{...data,requestMode}});if(id===generation.current)setIntui(r);
      }else{
        const r=await searchPrivateGetTransferStartingPrices({data});if(id===generation.current)setGT(r);
      }
      setClock(Date.now());
    }catch{if(id===generation.current)setMessage("Diagnostic request failed.");}
    finally{setBusy(false);}
  }
  if(!status||status.kind==="disabled")return null;
  return <section className="space-y-4 rounded-xl border bg-card p-5" aria-label="Private global supplier diagnostics">
    <h2 className="font-display text-xl font-bold">Global supplier diagnostics</h2>
    <p className="text-sm text-muted-foreground">Private, read-only testing. No automatic searches, booking creation or payments.</p>
    {status.kind==="authentication_required"?<form onSubmit={e=>void login(e)} className="space-y-3">
      <label className="block text-sm font-semibold">Private access password<input type="password" autoComplete="current-password" required maxLength={512} value={password} onChange={e=>setPassword(e.target.value)} className={field}/></label>
      <button type="submit" disabled={busy||!password} className="rounded-lg border px-4 py-2 font-semibold">Unlock global diagnostics</button>
    </form>:<>
      <button type="button" disabled={busy} onClick={()=>void logout()} className="text-sm font-semibold text-primary underline">Lock global diagnostics</button>
      <fieldset disabled={busy} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <TransferiseLocationAutocomplete<LiveLocation> label="Diagnostic pickup" selected={from} onSelected={p=>{clear();setFrom(p);}} search={search} fallbackSearch={fallback} onInputChange={clear} minCharacters={2} providerLabel="global" diagnostics={false} disabled={busy}/>
          <TransferiseLocationAutocomplete<LiveLocation> label="Diagnostic destination" selected={to} onSelected={p=>{clear();setTo(p);}} search={destinationSearch} fallbackSearch={destinationFallback} cacheContext={destinationBias??""} onInputChange={clear} minCharacters={2} providerLabel="global" diagnostics={false} disabled={busy}/>
        </div>
        {destinationBias&&<p className="text-xs text-muted-foreground">Destination suggestions prioritize {destinationBias.toUpperCase()}. Other countries remain available.</p>}
        {(from?.global?.precision==="area"||to?.global?.precision==="area")&&<p className="text-sm text-muted-foreground">Area reference selected. Prices are based on the displayed geographic reference point, not a confirmed pickup or drop-off address. Choose a specific address or hotel for exact-address testing.</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <label className="text-sm font-semibold">Pickup date<input type="date" required className={field} value={date} onChange={e=>{clear();setDate(e.target.value);}}/></label>
          <label className="text-sm font-semibold">Local pickup time<input type="time" required step={300} className={field} value={time} onChange={e=>{clear();setTime(e.target.value);}}/></label>
          <label className="text-sm font-semibold">Adults<input type="number" min={1} max={16} className={field} value={adults} onChange={e=>{clear();setAdults(Number(e.target.value));}}/></label>
          <label className="text-sm font-semibold">Suitcases<input type="number" min={0} max={16} className={field} value={luggage} onChange={e=>{clear();setLuggage(Number(e.target.value));}}/></label>
          <label className="text-sm font-semibold">Currency<select className={field} value={currency} onChange={e=>{clear();setCurrency(e.target.value==="USD"?"USD":"EUR");}}><option>EUR</option><option>USD</option></select></label>
        </div>
        <p className="text-xs text-muted-foreground">Travelpayouts conversion: {status.links?"configured":"not configured"} · GetTransfer: {status.getTransfer?"configured":"not configured"}. Locations by <a href="https://www.geoapify.com/" className="underline">Geoapify</a>, <a href="https://www.openstreetmap.org/copyright" className="underline">OpenStreetMap contributors</a>, <a href="https://ourairports.com/data/" className="underline">OurAirports</a>.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy||!from||!to||from.id===to.id||!date||!time} onClick={()=>void run("intui")} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">Test Intui.travel (GEO)</button>
          {from?.id.startsWith("ourairports|")&&<button type="button" disabled={busy||!to||from.id===to.id||!date||!time} onClick={()=>void run("intui","IG")} className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">Test Intui.travel (IG)</button>}
          {status.getTransfer&&<button type="button" disabled={busy||!from||!to||from.id===to.id||!date||!time} onClick={()=>void run("gettransfer")} className="rounded-lg border px-4 py-2 text-sm font-semibold disabled:opacity-50">Test GetTransfer</button>}
        </div>
        {from?.id.startsWith("ourairports|")&&<p className="text-xs text-muted-foreground">IG trial: uses the selected airport IATA and destination coordinates. Treat the entered local time as the flight arrival time for this trial.</p>}
      </fieldset>
      {busy&&<p role="status">Testing…</p>}
      {intui&&<div className="space-y-2 rounded-lg border p-3">
        <h3 className="font-semibold">Intui.travel · {intuiMode}</h3>
        {intui.kind==="ok"?<>
          <p>{intui.offers.length} normalized quotes · {intui.candidateCount} candidate links · {intui.convertedCount} converted URLs</p>
          {intui.airportGroupSelection&&<p className="text-xs text-muted-foreground">Matched airport group {intui.airportGroupSelection.selectedGroup}/{intui.airportGroupSelection.totalGroups} by IATA · {intui.airportGroupSelection.rawRowCount} raw rows. Exact drop-off address still requires confirmation.</p>}
          {Object.values(intui.linkDiagnostics).some(n=>n>0)&&<p className="text-sm">Link rejection counts: {Object.entries(intui.linkDiagnostics).filter(([,n])=>n>0).map(([reason,n])=>reason+": "+n).join(" · ")}</p>}
          <p className="text-xs text-muted-foreground">Conversion does not verify itinerary or commission. Inspect links manually, without placing a booking.</p>
          {intui.linkChecks.map((p,i)=><div key={i} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span>{p.category} · {formatMoney(p.price)}</span>{clock<p.linkExpiresAt?<a href={p.partnerUrl} target="_blank" rel="sponsored noopener noreferrer" referrerPolicy="no-referrer" className="underline">Inspect tracked link</a>:<span>Link expired</span>}</div>)}
        </>:<><p role="status">{intui.kind==="no_offers"?"No vehicle quotes returned by Intui for this search.":"Diagnostic: "+intui.kind+(intui.kind==="error"?" · "+intui.code:"")}</p>
          {"responseShape" in intui&&intui.responseShape&&<pre className="overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(intui.responseShape,null,2)}</pre>}
        </>}
      </div>}
      {gt&&<div className="space-y-2 rounded-lg border p-3">
        <h3 className="font-semibold">GetTransfer starting prices</h3>
        {gt.kind==="ok"?<><p>{gt.prices.length} starting prices · capacity not verified</p>{gt.prices.map(p=><p key={p.type}>{p.label} · From {formatMoney(p.price)}</p>)}<a href={PARTNER_LINKS.gettransfer} target="_blank" rel="sponsored noopener noreferrer" referrerPolicy="no-referrer" className="text-sm underline">Inspect fixed partner link</a></>:<p role="status">Diagnostic: {gt.code}</p>}
      </div>}
    </>}
    {message&&<p role="alert" className="text-sm">{message}</p>}
  </section>;
}
