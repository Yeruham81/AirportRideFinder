import { describe, expect, it } from "vitest";
import { managedCanonicalLocation } from "@/lib/managed-canonical";

describe("managed production canonical navigation", () => {
  it("preserves path and query on the fixed HTTPS www host", () => {
    expect(managedCanonicalLocation(new Request("http://airportridefinder.com/search?a=1&b=2"), true))
      .toBe("https://www.airportridefinder.com/search?a=1&b=2");
    expect(managedCanonicalLocation(new Request("https://airportridefinder.com/", { method: "HEAD" }), true))
      .toBe("https://www.airportridefinder.com/");
  });
  it("never permits an attacker-controlled redirect origin", () => {
    const target = managedCanonicalLocation(new Request("https://airportridefinder.com//other.example/path?q=1"), true);
    expect(new URL(target!).origin).toBe("https://www.airportridefinder.com");
    expect(new URL(target!).pathname).toBe("//other.example/path");
    expect(managedCanonicalLocation(new Request("https://airportridefinder.com.other.example/"), true)).toBeNull();
  });
  it("does not change legacy, canonical, unrelated, RPC or unsafe requests", () => {
    expect(managedCanonicalLocation(new Request("https://airportridefinder.com/"), false)).toBeNull();
    for (const url of ["https://www.airportridefinder.com/", "http://localhost/", "https://airportridefinder.com/_serverFn", "https://airportridefinder.com/_serverFn/example"]) {
      expect(managedCanonicalLocation(new Request(url), true)).toBeNull();
    }
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      expect(managedCanonicalLocation(new Request("https://airportridefinder.com/", { method }), true)).toBeNull();
    }
  });
});
