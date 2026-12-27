import { describe, expect, it } from "vitest";
import { boardFromUrl, greenhouseId, jobUrlKey } from "../src/urls.js";

describe("job URLs", () => {
  it("treats the posting and its apply page as the same job", () => {
    expect(jobUrlKey("https://jobs.lever.co/acme/1234/apply?lever-source=LinkedIn")).toBe("jobs.lever.co/acme/1234");
    expect(jobUrlKey("https://jobs.lever.co/acme/1234")).toBe("jobs.lever.co/acme/1234");
    expect(jobUrlKey("https://jobs.ashbyhq.com/Acme/abc-def/application")).toBe("jobs.ashbyhq.com/acme/abc-def");
    expect(jobUrlKey("https://www.example.com/careers/")).toBe("example.com/careers");
    expect(jobUrlKey("not a url")).toBeNull();
  });
  it("reads Greenhouse ids embedded on company sites", () => {
    expect(greenhouseId("https://www.robinhood.com/us/en/careers/openings/?gh_jid=6543210")).toBe("6543210");
    expect(greenhouseId("https://example.com/jobs")).toBeNull();
  });
  it("guesses the board name from job-board addresses", () => {
    expect(boardFromUrl("https://job-boards.greenhouse.io/stripe/jobs/123")).toBe("stripe");
    expect(boardFromUrl("https://jobs.lever.co/palantir/abc/apply")).toBe("palantir");
    expect(boardFromUrl("https://apply.workable.com/huggingface/j/AB12/")).toBe("huggingface");
    expect(boardFromUrl("https://example.com/careers")).toBeNull();
  });
});
