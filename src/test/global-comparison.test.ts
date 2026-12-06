import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
const m=vi.hoisted(()=>({fetch:vi.fn(),origin:"https://www.airportridefinder.com",host:"www.airportridefinder.com",headers:vi.fn()}));
vi.mock("@tanstack/react-start",()=>({createServerFn:()=>{
  let validate=(x:unknown)=>x;
  const builder={validator:(fn:typeof validate)=>{validate=fn;return builder;},
    handler:(fn:(x:{data:unknown})=>unknown)=>(input:{data:unknown})=>fn({data:validate(input.data)})};
  return builder;
}}));
vi.mock("@tanstack/react-start/server",()=>({getRequest:()=>new Request("https://"+m.host+"/"),getRequestHeader:()=>m.origin,setResponseHeader:m.headers}));
vi.mock("@/search/global-comparison.server",()=>({fetchGlobalComparison:m.fetch}));
import {searchGlobalComparison} from "@/search/global-comparison.functions";
const input={from:{id:"ourairports|1",query:"LHR",mode:"autocomplete" as const},to:{id:"geoapify|hotel",query:"Hotel",mode:"autocomplete" as const},date:"2027-01-05",time:"14:00",pickupTimeZone:"Europe/London",adults:2,children:0,infants:0,childSeats:0,boosters:0,luggage:2,skiBags:0,currency:"USD" as const};
const bridgeKey=Symbol.for("arf.managed-budget.v1");
const globals=globalThis as unknown as Record<symbol,unknown>;
beforeEach(()=>{
  vi.clearAllMocks();m.origin="https://www.airportridefinder.com";m.host="www.airportridefinder.com";
  for(const key of ["ARF_MANAGED_NODE","ARF_GEOAPIFY_ENABLED","PUBLIC_TRANSFER_SEARCH_ENABLED","ARF_GLOBAL_LOCATION_UI_ENABLED","ARF_GLOBAL_LOCATION_QUOTES_ENABLED","INTUI_LIVE_ENABLED"])vi.stubEnv(key,"true");
  vi.stubEnv("ARF_GEOAPIFY_API_KEY","unused");
  vi.stubEnv("GEOAPIFY_API_KEY","test_geocoder_key_123456");
  vi.stubEnv("INTUI_API_KEY","test_intui_key");
  vi.stubEnv("TRAVELPAYOUTS_API_TOKEN","test_token");vi.stubEnv("TRAVELPAYOUTS_MARKER","123");
  vi.stubEnv("GETTRANSFER_PRODUCTION_TOKEN","test_gt_key");
  vi.stubEnv("ARF_MANAGED_INTUI_PUBLIC_ENABLED",undefined);vi.stubEnv("ARF_MANAGED_GETTRANSFER_STARTING_PRICES_ENABLED",undefined);
  m.fetch.mockResolvedValue({intui:{status:"no_offers",offers:[]},gettransfer:{status:"ok",offers:[]}});
});
afterEach(()=>{delete globals[bridgeKey];vi.unstubAllEnvs();});
describe("Global comparison gateway",()=>{
  it("defaults off even with private keys and live diagnostics",async()=>{
    expect(await searchGlobalComparison({data:input})).toEqual({intui:{status:"disabled",offers:[]},gettransfer:{status:"disabled",offers:[]}});
    expect(m.fetch).toHaveBeenCalledWith(input,{intui:false,gettransfer:false});
  });
  it("requires canonical origin, explicit independent flags and durable budgets",async()=>{
    vi.stubEnv("ARF_MANAGED_INTUI_PUBLIC_ENABLED","true");vi.stubEnv("ARF_MANAGED_GETTRANSFER_STARTING_PRICES_ENABLED","true");
    m.origin="https://other.test";
    expect((await searchGlobalComparison({data:input})).intui.status).toBe("error");
    expect(m.fetch).not.toHaveBeenCalled();
    m.origin="https://www.airportridefinder.com";
    expect(await searchGlobalComparison({data:input})).toEqual({intui:{status:"rate_limited",offers:[]},gettransfer:{status:"rate_limited",offers:[]}});
    const intuiBudget=vi.fn(()=>false),getTransferBudget=vi.fn(()=>true);
    globals[bridgeKey]={intuiBudget,getTransferBudget};
    expect(await searchGlobalComparison({data:input})).toEqual({intui:{status:"rate_limited",offers:[]},gettransfer:{status:"ok",offers:[]}});
    expect(m.fetch).toHaveBeenLastCalledWith(input,{intui:false,gettransfer:true});
    intuiBudget.mockReturnValue(true);
    expect(await searchGlobalComparison({data:input})).toEqual({intui:{status:"no_offers",offers:[]},gettransfer:{status:"ok",offers:[]}});
    expect(m.fetch).toHaveBeenLastCalledWith(input,{intui:true,gettransfer:true});
    expect(m.headers).toHaveBeenCalledWith("Cache-Control","private, no-store");
  });
});
