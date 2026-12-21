import { describe, expect, it } from "vitest";
import { fetchJobs, normalize } from "../src/sources/greenhouse.js";
import { fakeFetch, fixture } from "./helpers.js";

describe("greenhouse adapter", () => {
  it("normalizes jobs and strips HTML", () => {
    const jobs = normalize("Acme", fixture("greenhouse.json"));
    expect(jobs.map((j) => j.externalId)).toEqual(["101", "102"]);
    expect(jobs[0].description).toBe("Build APIs in Python . 0-2 years of experience.");
    expect(jobs[0].remote).toBe(false);
    expect(jobs[1].remote).toBe(true);
    expect(jobs[1].postedAt).toBeInstanceOf(Date);
  });

  it("fetches through the (fake) network", async () => {
    const jobs = await fetchJobs("acme", "Acme", fakeFetch({ "boards-api.greenhouse.io": fixture("greenhouse.json") }));
    expect(jobs).toHaveLength(2);
  });

  it("throws a clear error on HTTP failure", async () => {
    await expect(fetchJobs("acme", "Acme", fakeFetch({ greenhouse: 500 }))).rejects.toThrow("HTTP 500");
  });
});
