import { describe, expect, it } from "vitest";
import type { LiveLocation } from "@/domain/live";
import { mapGlobalProviderRefs, mappingQueries } from "@/search/global-provider-mapping";
import { liveSearchParams, parseLiveSearchParams, liveSearchKey } from "@/search/live-validation";
import { LIVE_FROM, LIVE_TO } from "./live-fixtures";

const airport: LiveLocation = {
  ...LIVE_FROM, id: "ourairports|123", name: "Antalya Airport", kind: "airport", iata:"AYT",
  country:"TR", refs:{}, global:{source:"ourairports",countryCode:"tr",city:"Antalya",coords:{lat:36.9,lng:30.8},precision:"airport_reference"},
};
const hotel: LiveLocation = {
  ...airport, id:"geoapify|hotel", kind:"hotel", name:"Rixos Downtown Antalya Hotel",iata:null,
  global:{...airport.global!, source:"geoapify",precision:"point",mode:"forward",countryBias:"tr"},
};
const tf: LiveLocation = { ...LIVE_FROM, name:"Antalya Airport",kind:"airport",country:"Türkiye",iata:"AYT",refs:{transferise:{id:"airport:123",query:"AYT"}} };
const alps: LiveLocation = { ...tf, id:"alps2alps|airport-1",iata:null,refs:{alps2alps:{id:"airport-1",query:"Antalya"}} };
describe("Conservative global provider identity",()=>{
  it("maps explicit airport code or exact same-country name, never a different code or airport hotel",()=>{
    expect(mapGlobalProviderRefs(airport,[tf,alps],["transferise","alps2alps"]).refs).toEqual({...tf.refs,...alps.refs});
    expect(mapGlobalProviderRefs(airport,[{...tf,iata:"IST"},{...alps,kind:"hotel"}],["transferise","alps2alps"]).refs).toEqual({});
    expect(mapGlobalProviderRefs(airport,[{...tf,country:"France"}],["transferise"]).refs).toEqual({});
  });
  it("rejects missing country, ambiguous IDs and locality-free hotel matches",()=>{
    expect(mapGlobalProviderRefs(airport,[{...tf,country:null}],["transferise"]).refs).toEqual({});
    expect(mapGlobalProviderRefs(airport,[tf,{...tf,refs:{transferise:{id:"airport:456",query:"AYT"}}}],["transferise"]).refs).toEqual({});
    const exact={...LIVE_TO,name:hotel.name,kind:"hotel",country:"Türkiye",label:hotel.name};
    expect(mapGlobalProviderRefs(hotel,[exact],["transferise"]).refs).toEqual(exact.refs);
    expect(mapGlobalProviderRefs(hotel,[{...exact,kind:"city"},{...exact,name:"Rixos Premium",label:"Rixos Premium Antalya"}],["transferise"]).refs).toEqual({});
    const generic={...hotel,name:"Grand Hotel"};
    expect(mapGlobalProviderRefs(generic,[{...exact,name:"Grand Hotel",label:"Grand Hotel"}],["transferise"]).refs).toEqual({});
    expect(mapGlobalProviderRefs({...hotel,kind:"address"},[exact],["transferise"]).refs).toEqual({});
  });
  it("uses bounded location lookups, and preserves geocoder context across URL restoration",()=>{
    expect(mappingQueries(airport)).toEqual(["AYT","Antalya"]);
    expect(mappingQueries(hotel)).toEqual([hotel.name]);
    const request={from:airport,to:hotel,date:"2027-01-01",time:"14:00",timeZone:"Europe/Istanbul",adults:2,children:0,infants:0,childSeats:0,boosters:0,luggage:2,skiBags:0,currency:"EUR" as const};
    const params=liveSearchParams(request);
    expect(params.tomode).toBe("forward");
    expect(params.tobias).toBe("tr");
    expect(parseLiveSearchParams(params as Record<string,unknown>).tomode).toBe("forward");
    expect(liveSearchKey(params)).not.toBe(liveSearchKey({...params,tomode:"autocomplete"}));
  });
});
