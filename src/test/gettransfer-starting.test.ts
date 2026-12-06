import {describe,it,expect} from "vitest";
import {startingPrices} from "@/providers/gettransfer/starting-prices";
import {parseRouteInfo} from "@/providers/gettransfer/route-info";
import {PARTNER_LINKS} from "@/providers/affiliate-links";
describe("GetTransfer separate affiliate starting prices",()=>{
  it("prefers valid min, uses book_now only as a From fallback, excludes mismatched currencies and unknown types",()=>{
    const parsed=parseRouteInfo({data:{success:true,prices:{
      economy:{min:"€35",book_now:"€48"},
      van:{min:"€70"},
      comfort:{book_now:"€60"},
      business:{min:"US$20"},
      premium:{min:"€0"},
      unknown:{min:"€10"},
      constructor:{min:"€10"},
    }}},"EUR")!;
    expect(startingPrices(parsed,"EUR").map(p=>[p.type,p.price.minor,p.priceSource])).toEqual([
      ["economy",3500,"min"],["van",7000,"min"],["comfort",6000,"book_now"],
    ]);
    expect(startingPrices({...parsed,success:false},"EUR")).toEqual([]);
    expect(startingPrices(parsed,"USD")).toEqual([]);
    expect(startingPrices({...parsed,requestedCurrency:null},"EUR")).toEqual([]);
    const usd = parseRouteInfo({data:{success:true,prices:{business:{min:"US$20"}}}},"USD")!;
    expect(startingPrices(usd,"USD").map(p=>p.price)).toEqual([{currency:"USD",minor:2000}]);
  });
  it("keeps both supplied project links constant and separate",()=>{
    expect(PARTNER_LINKS.gettransfer).toBe("https://gettransfer.tpk.lv/plVWB2Uz");
    expect(PARTNER_LINKS.intui).toBe("https://intui.tpk.lv/vWeK424a");
  });
});
