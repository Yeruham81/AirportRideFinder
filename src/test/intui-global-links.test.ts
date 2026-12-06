import {describe,it,expect,vi} from "vitest";
import {createIntuiPartnerLinks,validIntuiPartnerUrl} from "@/providers/intui/travelpayouts-links.server";
import {extractIntuiBookingCandidates,validIntuiOrderUrl,emptyBookingLinkDiagnostics} from "@/providers/intui/booking-candidates.server";
import {chooseIntuiComparisonCandidates,linkedIntuiComparisonOffers,INTUI_COMPARISON_MAX_AGE_MS} from "@/providers/intui/comparison-offers";
import {normalizeIntuiOffers} from "@/providers/intui/normalize";
import {buildGlobalIntuiQuery} from "@/providers/intui/global-query";
import type {GlobalLocation} from "@/domain/global-location";
import type {GlobalQuoteInput} from "@/providers/gettransfer/global-query";

const hotel:GlobalLocation={id:"geoapify|a",name:"Hotel A",label:"Hotel A",countryCode:"gb",country:"United Kingdom",city:"London",coords:{lat:51.5,lng:-0.1},timeZone:"Europe/London",kind:"hotel",precision:"point",category:"accommodation.hotel",resultType:"amenity",source:"geoapify",attribution:null};
const from={kind:"geoapify" as const,place:hotel};
const to={kind:"geoapify" as const,place:{...hotel,id:"geoapify|b",coords:{lat:51.47,lng:-0.45}}};
const input:GlobalQuoteInput={date:"2027-01-05",time:"14:05",adults:2,children:0,infants:0,childSeats:0,boosters:0,luggage:2,skiBags:0,currency:"EUR"};
const now=new Date("2026-12-06T12:00:00Z");
const query=buildGlobalIntuiQuery(input,from,to,null,now)!;
const order="https://en.intui.travel/order/private/opaque";
const partner="https://intui.tpk.lv/test-only";
const row={info:{productid:"one",vehicle_type:"private",perperson:false,maxpax:"4",luggage:3,vehicle_class:"Standard",type_vehicle:"Sedan",intuiUrlOrderSingle:order},pricing:{allprice:{EUR:45}}};
const body={status:"ok",response:{route:{travelling:[{...row,info:{...row.info,luggage:0}},row]}}};
describe("Intui global query and partner links",()=>{
  it("rejects unsupported currencies, extras, wrong times and same locations without rounding",()=>{
    expect(query).toMatchObject({adults:2,arrivalDateTime:"2027-01-05T14:05:00",currency:"EUR",gpsLatR:51.5,gpsLngEnd:-0.45});
    for(const change of [{time:"14:03"},{currency:"GBP" as const},{children:1},{skiBags:1},{date:"2026-12-01"}])expect(buildGlobalIntuiQuery({...input,...change},from,to,null,now)).toBeNull();
    expect(buildGlobalIntuiQuery(input,from,from,null,now)).toBeNull();
  });
  it("normalizes and matches the same priced row with a GEO metadata-only sibling",()=>{
    const fixture={status:"ok",response:{metadata:{LocationInfo:{ResortId:123}},...body.response}};
    const normalized=normalizeIntuiOffers(fixture,query,{searchRef:"geo-test",retrievedAt:now.toISOString(),passengers:2,luggage:2});
    expect(normalized.offers).toHaveLength(1);
    expect(extractIntuiBookingCandidates(fixture,normalized.offers,"test-key").map(c=>c.orderUrl)).toEqual([order]);
  });
  it("normalizes and maps exactly the eligible Bangkok rows from the sole travelling array",()=>{
    const rows=Array.from({length:24},(_,i)=>({
      ...row,info:{...row.info,productid:"mock-"+i,luggage:i===0?0:3,
        intuiUrlOrderSingle:order+"-"+i},
    }));
    const fixture={status:"ok",response:{
      a:{LocationInfo:{ResortId:123},extra:{info:row.info,pricing:row.pricing}},
      b:{LocationInfo:{ResortId:456},extra:true},
      c:{LocationInfo:{ResortId:789},extra:"ignored",travelling:rows},
    }};
    const result=normalizeIntuiOffers(fixture,query,{searchRef:"bangkok-shape",retrievedAt:now.toISOString(),passengers:2,luggage:2});
    expect(result.offers).toHaveLength(23);
    expect(result.omittedCount).toBe(1);
    const candidates=extractIntuiBookingCandidates(fixture,result.offers,"test-key");
    expect(candidates.map(c=>c.orderUrl)).toEqual(rows.slice(1).map(r=>r.info.intuiUrlOrderSingle));
    expect(candidates[0]?.offer.id).toBe("intui:bangkok-shape:1");
    const ambiguous={status:"ok",response:{...fixture.response,d:{LocationInfo:{},travelling:rows}}};
    expect(normalizeIntuiOffers(ambiguous,query,{searchRef:"ambiguous",retrievedAt:now.toISOString(),passengers:2,luggage:2}).status).toBe("malformed_response");
    expect(extractIntuiBookingCandidates(ambiguous,result.offers,"test-key")).toEqual([]);
  });
  it("bounds public conversion to ten unique links while preserving vehicle categories",()=>{
    const rows=Array.from({length:12},(_,i)=>({...row,info:{...row.info,productid:"sedan-"+i,intuiUrlOrderSingle:order+"-"+i},pricing:{allprice:{EUR:40+i}}}));
    rows.push({...row,info:{...row.info,productid:"minivan",type_vehicle:"Minivan",intuiUrlOrderSingle:order+"-van"},pricing:{allprice:{EUR:99}}});
    const fixture={status:"ok",response:{route:{LocationInfo:{},travelling:rows}}};
    const normalized=normalizeIntuiOffers(fixture,query,{searchRef:"public",retrievedAt:now.toISOString(),passengers:2,luggage:2});
    const candidates=extractIntuiBookingCandidates(fixture,normalized.offers,"test-key");
    const chosen=chooseIntuiComparisonCandidates(candidates);
    expect(chosen).toHaveLength(10);
    expect(chosen.map(c=>c.offer.category)).toContain("minivan");
    const first=chosen[0]!;
    const result=linkedIntuiComparisonOffers(chosen,new Map([[first.orderUrl,partner]]),now.getTime(),2);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({providerId:"intui",bookingUrl:partner,confirmedBags:2,expiresAt:now.getTime()+INTUI_COMPARISON_MAX_AGE_MS});
    expect(JSON.stringify(result)).not.toContain(order);
    expect(linkedIntuiComparisonOffers(chosen,new Map(),now.getTime(),2)).toEqual([]);
  });
  it("matches only the exact normalized original row and does not leak order URLs into normal offers",()=>{
    const result=normalizeIntuiOffers(body,query,{searchRef:"test",retrievedAt:now.toISOString(),passengers:2,luggage:2});
    expect(result.offers).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain(order);
    expect(extractIntuiBookingCandidates(body,result.offers,"test-key").map(x=>x.orderUrl)).toEqual([order]);
    expect(extractIntuiBookingCandidates(body,[{...result.offers[0]!,providerOfferId:"wrong"}],"test-key")).toEqual([]);
    expect(extractIntuiBookingCandidates(body,result.offers,"opaque")).toEqual([]);
  });
  it("accepts the exact capitalized GEO sample field and safely encodes literal query spaces",()=>{
    const officialStyle="https://en.intui.travel/transfer/p_12345/?transfer_search[NumberOfAdults]=2&pcd_description=Private Sedan&opaque=a%2Bb";
    const expected=officialStyle.replace("Private Sedan","Private%20Sedan");
    const {intuiUrlOrderSingle:ignored,...info}=row.info;
    const fixture={status:"ok",response:{route:{travelling:[{...row,info:{...info,IntuiUrlOrderSingle:officialStyle}}]}}};
    const result=normalizeIntuiOffers(fixture,query,{searchRef:"test",retrievedAt:now.toISOString(),passengers:2,luggage:2});
    const diagnostics=emptyBookingLinkDiagnostics();
    expect(extractIntuiBookingCandidates(fixture,result.offers,"test-key",diagnostics).map(x=>x.orderUrl)).toEqual([expected]);
    expect(validIntuiOrderUrl(expected)).toBe(expected);
    expect(validIntuiOrderUrl("https://en.intui.travel/transfer/unsafe path")).toBeNull();
    expect(validIntuiOrderUrl("https://en.intui.travel/transfer/p_12345/?x=bad\nheader")).toBeNull();
    expect(Object.values(diagnostics).reduce((a,b)=>a+b,0)).toBe(0);
    const conflicting={status:"ok",response:{route:{travelling:[{...row,info:{...row.info,IntuiUrlOrderSingle:officialStyle}}]}}};
    expect(extractIntuiBookingCandidates(conflicting,result.offers,"test-key",diagnostics)).toEqual([]);
    expect(diagnostics.conflicting_fields).toBe(1);
    const identical={status:"ok",response:{route:{travelling:[{...row,info:{...row.info,IntuiUrlOrderSingle:order}}]}}};
    expect(extractIntuiBookingCandidates(identical,result.offers,"test-key").map(x=>x.orderUrl)).toEqual([order]);
  });
  it("reports only aggregate rejection reasons, never raw URLs or secrets",()=>{
    const cases=[
      [undefined,"missing"],["","empty_or_nonstring"],["bad","invalid_url"],
      ["http://en.intui.travel/order","insecure_scheme"],
      ["https://other.example/order","unexpected_host"],
      ["https://en.intui.travel/","unsafe_url"],
      ["https://en.intui.travel/order/mock-secret","secret_echo"],
    ] as const;
    for(const [url,reason] of cases){
      const fixture={status:"ok",response:{route:{travelling:[{...row,info:{...row.info,intuiUrlOrderSingle:url}}]}}};
      const result=normalizeIntuiOffers(fixture,query,{searchRef:"test",retrievedAt:now.toISOString(),passengers:2,luggage:2});
      const diagnostics=emptyBookingLinkDiagnostics();
      expect(extractIntuiBookingCandidates(fixture,result.offers,"mock-secret",diagnostics)).toEqual([]);
      expect(diagnostics[reason]).toBe(1);
      expect(Object.values(diagnostics).reduce((a,b)=>a+b,0)).toBe(1);
      expect(JSON.stringify(diagnostics)).not.toContain("mock-secret");
      expect(JSON.stringify(diagnostics)).not.toContain("https://");
    }
  });
  it("rejects arbitrary redirect hosts, credentials and insecure links",()=>{
    for(const u of ["http://en.intui.travel/order","https://en.intui.travel.evil.test/order","https://x@en.intui.travel/order","https://en.intui.travel/","https://en.intui.travel/api/key"])expect(validIntuiOrderUrl(u)).toBeNull();
    expect(validIntuiPartnerUrl("https://intui.tpk.lv.evil.test/test")).toBeNull();
  });
  it("converts only exact full URLs under the approved project and marker",async()=>{
    const fake=vi.fn(async()=>Response.json({code:"success",result:{trs:612294,marker:123,links:[{url:order,code:"success",partner_url:partner}]}}));
    expect(await createIntuiPartnerLinks([order],{marker:"123",token:"mock-secret",fetchImpl:fake})).toEqual(new Map([[order,partner]]));
    const [url,init]=fake.mock.calls[0] as unknown as [string,RequestInit];
    expect(url).toBe("https://api.travelpayouts.com/links/v1/create");
    expect(init.redirect).toBe("manual");
    expect(JSON.parse(String(init.body))).toEqual({trs:612294,marker:123,shorten:true,links:[{url:order,sub_id:"arf_search"}]});
    const wrong=vi.fn(async()=>Response.json({code:"success",result:{trs:42,marker:123,links:[{url:order,code:"success",partner_url:partner}]}}));
    expect((await createIntuiPartnerLinks([order],{marker:"123",token:"mock-secret",fetchImpl:wrong})).size).toBe(0);
    fake.mockClear();
    expect((await createIntuiPartnerLinks([order],{marker:"123",token:undefined,fetchImpl:fake})).size).toBe(0);
    expect(fake).not.toHaveBeenCalled();
  });
});
