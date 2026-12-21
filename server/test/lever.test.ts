// These tests describe what YOUR Lever adapter must do. They fail until you implement it.
import { describe, expect, it } from "vitest";
import { fetchJobs, normalize } from "../src/sources/lever.js";
import { fakeFetch, fixture } from "./helpers.js";

describe("lever adapter", () => {
  it("normalizes the array response", () => {
    const [job] = normalize("Acme", fixture("lever.json"));
    expect(job.source).toBe("lever");
    expect(job.externalId).toBe("abc");
    expect(job.title).toBe("Software Engineer (Early Career)");
    expect(job.location).toBe("Los Angeles, CA");
    expect(job.url).toBe("https://jobs.lever.co/acme/abc");
    expect(job.remote).toBe(true); // workplaceType: "remote"
    expect(job.description).toContain("React and TypeScript");
    expect(job.postedAt?.getTime()).toBe(1765800000000);
  });

  it("fetches through the (fake) network", async () => {
    const jobs = await fetchJobs("acme", "Acme", fakeFetch({ "api.lever.co": fixture("lever.json") }));
    expect(jobs).toHaveLength(1);
  });
});
