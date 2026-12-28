import { describe, expect, it } from "vitest";
import { liveDemo } from "../src/demoLive.js";
import { fixture } from "./helpers.js";

// A fake internet: Greenhouse boards answer with the fixture, everything else fails, one board hangs.
const fakeNet = (hangOn = "never") =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.includes(hangOn)) {
      // never answers until aborted, like a very slow job board
      return new Promise<Response>((_, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
    }
    if (url.includes("boards-api.greenhouse.io")) return new Response(JSON.stringify(fixture("greenhouse.json")), { status: 200 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;

describe("liveDemo (serverless collector)", () => {
  it("collects, builds the demo data, and lists boards that failed", async () => {
    const data = await liveDemo({ adzuna: null, fetchFn: fakeNet() });
    expect(data.live).toBe(true);
    expect(data.resume).toContain("ALEX RIVERA"); // fictional resume only
    expect(data.matches.funnel.collected).toBeGreaterThan(0);
    expect(data.skipped.length).toBeGreaterThan(0); // lever/ashby/... boards returned 404 here
  });

  it("stops waiting for slow boards when the time budget runs out", async () => {
    const started = Date.now();
    const data = await liveDemo({ adzuna: null, fetchFn: fakeNet("api.lever.co"), budgetMs: 300 });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(data.skipped.some((e) => /Gauntlet|Palantir|Spotify/.test(e))).toBe(true);
  });
});
