// Exercise 2: make these pass after Lever.
import { describe, expect, it } from "vitest";
import { normalize } from "../src/sources/ashby.js";
import { fixture } from "./helpers.js";

describe("ashby adapter", () => {
  it("normalizes jobs", () => {
    const [job] = normalize("Acme", fixture("ashby.json"));
    expect(job).toMatchObject({ source: "ashby", externalId: "z9", title: "Data Engineer I", remote: false });
    expect(job.url).toBe("https://jobs.ashbyhq.com/acme/z9");
    expect(job.postedAt?.toISOString()).toBe("2026-12-10T08:00:00.000Z");
  });
});
