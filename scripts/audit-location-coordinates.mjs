// One-shot location capability diagnostic. Fixed public place names only.
// No quotes, bookings, retries, raw responses, credential output or user data.
import { setDefaultResultOrder } from "node:dns";
import { setDefaultAutoSelectFamily } from "node:net";
setDefaultResultOrder("ipv4first");setDefaultAutoSelectFamily(false);
const maxBytes=2_000_000;
async function request(url,headers={}){
  const r=await fetch(url,{headers:{Accept:"application/json",...headers},redirect:"manual",signal:AbortSignal.timeout(15000)});
  if(!r.ok){await r.body?.cancel();return {status:r.status};}
  if(!r.body)return {status:r.status,error:"empty_body"};
  const reader=r.body.getReader();let size=0;const chunks=[];
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();return {status:r.status,error:"body_limit"};}chunks.push(value);}
    return {status:r.status,body:JSON.parse(Buffer.concat(chunks).toString("utf8"))};
  }catch{return {status:r.status,error:"invalid_body"};}finally{reader.releaseLock();}
}
const pairs=[["latitude","longitude"],["lat","lng"],["lat","lon"],["gpsLat","gpsLng"],["station_lat","station_lng"],["station_latitude","station_longitude"],["resort_lat","resort_lng"],["resort_latitude","resort_longitude"],["station_lat","station_lon"],["resort_lat","resort_lon"]];
const nested=["coords","coordinates","location","geometry","position","geo","station","resort"];
function number(x){return typeof x==="number"?x:typeof x==="string"&&/^-?\d+(?:\.\d+)?$/.test(x)?Number(x):NaN;}
function valid(a,b){return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a)<=90&&Math.abs(b)<=180&&!(a===0&&b===0);}
function fields(row){
  if(!row||typeof row!=="object"||Array.isArray(row))return [];
  const found=[];
  for(const [a,b] of pairs)if(valid(number(row[a]),number(row[b])))found.push(a+"+"+b);
  for(const key of nested){
    const value=row[key];if(!value||typeof value!=="object"||Array.isArray(value))continue;
    for(const [a,b] of pairs)if(valid(number(value[a]),number(value[b])))found.push(key+"."+a+"+"+b);
    if(key==="geometry"&&value.type==="Point"&&Array.isArray(value.coordinates)&&valid(number(value.coordinates[1]),number(value.coordinates[0])))found.push("geometry.Point");
  }
  return found;
}
function summarize(source,query,result,select){
  const rows=select(result.body);
  const report={source,query,httpStatus:result.status??null,error:result.error??null,rows:Array.isArray(rows)?rows.length:null,coordinateRows:0,coordinatePatterns:{},byKind:{}};
  if(Array.isArray(rows))for(const row of rows){
    const rawKind=row?.kind??row?.type;
    const kind=["airport","hotel","city","resort","destination","train_station","area","address","station","region","district","point_of_interest"].includes(rawKind)?rawKind:"other";
    const group=report.byKind[kind]??(report.byKind[kind]={rows:0,coordinateRows:0});
    group.rows++;
    const matched=fields(row);
    if(matched.length){group.coordinateRows++;report.coordinateRows++;for(const m of matched)report.coordinatePatterns[m]=(report.coordinatePatterns[m]??0)+1;}
  }
  console.log("COORDINATE_AUDIT "+JSON.stringify(report));
}
async function check(source,query,url,headers,select){
  try{summarize(source,query,await request(url,headers),select);}
  catch{summarize(source,query,{error:"network_or_timeout"},select);}
}
const tf=process.env.TRANSFERISE_PRODUCTION_API_KEY?.trim();
if(tf&&tf.startsWith("tfx_")&&!tf.startsWith("tfx_test_")){
  for(const q of ["Antalya Airport","Rixos Downtown","London"]){
    const url=new URL("https://transferise.com/api/widget.php");url.searchParams.set("action","places");url.searchParams.set("q",q);
    await check("transferise",q,url,{"X-Api-Key":tf},b=>b?.ok===true?b.results:null);
  }
}else console.log("COORDINATE_AUDIT "+JSON.stringify({source:"transferise",status:"production_key_unavailable_in_ci"}));
for(const q of ["Geneva","Chamonix"]){
  const url=new URL("https://booking.alps2alps.com/api/public/v1/locations/search");url.searchParams.set("q",q);
  await check("alps_locations",q,url,{},b=>b);
}
await check("alps_catalog","active routes","https://booking.alps2alps.com/api/resource/routes",{},b=>Array.isArray(b)?b.filter(row=>row?.is_active===1||row?.is_active===true):null);
// Hotel lookup is a distinct regional endpoint; not a general geocoder.
await check("alps_accommodations","Chamonix: clos","https://booking.alps2alps.com/api/public/v1/accommodations?resort_id=11&q=clos&limit=10",{},b=>b?.data);
