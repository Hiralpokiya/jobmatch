import { describe, expect, it } from "vitest";
import { collectAdzuna, normalize, search } from "../src/sources/adzuna.js";
import { fakeFetch, fixture } from "./helpers.js";

const keys = { appId: "id", appKey: "key" };

describe("adzuna adapter", () => {
  it("normalizes results: clean titles, city/state, company, remote", () => {
    const jobs = normalize(fixture("adzuna.json"));
    expect(jobs[0]).toMatchObject({
      source: "adzuna", externalId: "4410001", company: "Acme Payments", title: "Junior Software Engineer",
      location: "Irvine, California, USA", remote: false, url: "https://www.adzuna.com/land/ad/4410001",
    });
    expect(jobs[0].postedAt).toBeInstanceOf(Date);
    expect(jobs[1]).toMatchObject({ remote: true, postedAt: null });
  });

  it("sends the keys and search words, and stops after a short page", async () => {
    const urls: string[] = [];
    const spy = (async (u: string) => {
      urls.push(String(u));
      return new Response(JSON.stringify(fixture("adzuna.json")), { status: 200 });
    }) as unknown as typeof fetch;
    const jobs = await search({ what: "software engineer" }, keys, spy);
    expect(jobs).toHaveLength(2);
    expect(urls).toHaveLength(1); // 2 results < 50 per page, so no page 2
    expect(urls[0]).toContain("/jobs/us/search/1?");
    expect(urls[0]).toContain("what=software+engineer");
    expect(urls[0]).toContain("app_id=id");
  });

  it("drops duplicates across searches and explains a rejected key", async () => {
    const ok = await collectAdzuna([{ what: "a" }, { what: "b" }], keys, fakeFetch({ "api.adzuna.com": fixture("adzuna.json") }));
    expect(ok.jobs).toHaveLength(2);
    const bad = await collectAdzuna([{ what: "a" }, { what: "b" }], keys, fakeFetch({ "api.adzuna.com": 401 }));
    expect(bad.errors).toEqual(["Adzuna: key rejected. Check ADZUNA_APP_ID and ADZUNA_APP_KEY in .env"]);
  });
});
