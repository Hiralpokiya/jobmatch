import { describe, expect, it } from "vitest";
import { fetchJobs, locationText } from "../src/sources/smartrecruiters.js";
import { detectCountries } from "../src/countries.js";
import { fakeFetch, fixture } from "./helpers.js";

describe("smartrecruiters adapter", () => {
  it("lists postings, fetches each one's details, and joins the description sections", async () => {
    const jobs = await fetchJobs("Acme", "Acme", fakeFetch({
      "postings/744000001": fixture("smartrecruiters-detail.json"), // details first: more specific URL
      "postings/744000002": 500,                                    // a failed detail request
      "postings?limit": fixture("smartrecruiters-list.json"),
    }));
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: "smartrecruiters", externalId: "744000001", title: "Software Engineer, New Grad",
      location: "Austin, TX, United States", remote: false,
      url: "https://jobs.smartrecruiters.com/Acme/744000001-software-engineer-new-grad",
    });
    expect(jobs[0].description).toBe(
      "Company Description\nWe build payments.\n\nJob Description\n• Build APIs in TypeScript\n\nQualifications\n0-2 years of experience.",
    );
    // the job whose details failed is kept, just without a description
    expect(jobs[1]).toMatchObject({ externalId: "744000002", remote: true, description: "" });
    expect(jobs[1].url).toBe("https://jobs.smartrecruiters.com/Acme/744000002");
  });

  it("turns country codes into names the country filter understands", () => {
    expect(locationText({ city: "Berlin", country: "de" })).toBe("Berlin, Germany");
    expect(detectCountries(locationText({ city: "Austin", region: "TX", country: "us" }))).toEqual(["United States"]);
  });

  it("throws a clear error when the company isn't found", async () => {
    await expect(fetchJobs("nope", "Nope", fakeFetch({ "postings?limit": 404 }))).rejects.toThrow("SmartRecruiters nope: HTTP 404");
  });
});
