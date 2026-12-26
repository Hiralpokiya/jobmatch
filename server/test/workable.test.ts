import { describe, expect, it } from "vitest";
import { fetchJobs, normalize } from "../src/sources/workable.js";
import { fakeFetch, fixture } from "./helpers.js";

describe("workable adapter", () => {
  it("normalizes jobs with location, remote flag and readable description", () => {
    const jobs = normalize("Acme", "acme", fixture("workable.json"));
    expect(jobs[0]).toMatchObject({
      source: "workable", externalId: "AB12CD34", title: "Full Stack Engineer",
      location: "New York, New York, United States", remote: false, url: "https://apply.workable.com/j/AB12CD34",
      description: "React and Node.js.\n\n1+ years of experience.",
    });
    expect(jobs[0].postedAt).toBeInstanceOf(Date);
    expect(jobs[1]).toMatchObject({ remote: true, url: "https://apply.workable.com/acme/j/EF56GH78/", postedAt: null });
  });

  it("fetches through the (fake) network", async () => {
    const jobs = await fetchJobs("acme", "Acme", fakeFetch({ "apply.workable.com": fixture("workable.json") }));
    expect(jobs).toHaveLength(2);
  });

  it("throws a clear error on HTTP failure", async () => {
    await expect(fetchJobs("acme", "Acme", fakeFetch({ workable: 404 }))).rejects.toThrow("Workable acme: HTTP 404");
  });
});
