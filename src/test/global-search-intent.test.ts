import {afterEach,describe,expect,it,vi} from "vitest";
import {commitGlobalSearch,peekGlobalSearch,takeGlobalSearch} from "@/search/global-search-intent";
afterEach(()=>vi.useRealTimers());
describe("Private global search intent",()=>{
  it("allows one claim and expires unclaimed intentions",()=>{
    vi.useFakeTimers();
    const p=commitGlobalSearch({from:"ourairports|1",toq:"private address"});
    expect(Object.keys(p)).toEqual(["r"]);
    expect(takeGlobalSearch("private-forged")).toBeNull();
    expect(takeGlobalSearch(p.r)?.toq).toBe("private address");
    expect(takeGlobalSearch(p.r)).toBeNull();
    const q=commitGlobalSearch({toq:"old"});
    vi.advanceTimersByTime(120001);
    expect(peekGlobalSearch(q.r)).toBeNull();
    const a=commitGlobalSearch({toq:"first"});
    const b=commitGlobalSearch({toq:"second"});
    expect(takeGlobalSearch(a.r)).toBeNull();
    expect(takeGlobalSearch(b.r)?.toq).toBe("second");
  });
});
