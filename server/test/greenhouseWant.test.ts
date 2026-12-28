import { describe, expect, it } from "vitest";
import { fetchJobs } from "../src/sources/greenhouse.js";
import { collect } from "../src/collect.js";

const now = Date.now();
const listed = {
  jobs: [
    { id: 1, title: "Software Engineer", absolute_url: "https://x/1", location: { name: "Austin, TX" }, first_published: new Date(now - 2 * 864e5).toISOString() },
    { id: 2, title: "Account Executive", absolute_url: "https://x/2", location: { name: "Austin, TX" }, first_published: new Date(now - 864e5).toISOString() },
    { id: 3, title: "Data Engineer", absolute_url: "https://x/3", location: { name: "Remote" }, first_published: new Date(now - 90 * 864e5).toISOString() },
    { id: 4, title: "Frontend Engineer", absolute_url: "https://x/4", location: { name: "NYC" }, updated_at: new Date(now).toISOString() },
  ],
};

function fakeGreenhouse() {
  const calls: string[] = [];
  const fetchFn = (async (url: string) => {
    calls.push(url);
    if (url.endsWith("/jobs")) return new Response(JSON.stringify(listed));             // list, no descriptions
    if (url.endsWith("?content=true")) return new Response(JSON.stringify({ jobs: listed.jobs.map((j) => ({ ...j, content: "<p>All</p>" })) }));
    if (url.endsWith("/4")) return new Response("down", { status: 503 });
    const id = Number(url.split("/").pop());
    return new Response(JSON.stringify({ ...listed.jobs.find((j) => j.id === id), content: "<p>Build <b>React</b> apps</p>" }));
  }) as unknown as typeof fetch;
  return { calls, fetchFn };
}
const want = (j: { title: string; postedAt: Date | null }) => /engineer/i.test(j.title) && !!j.postedAt && now - j.postedAt.getTime() < 21 * 864e5;

describe("Greenhouse for auto-discovered companies", () => {
  it("lists without descriptions, then fetches descriptions only for wanted jobs", async () => {
    const { calls, fetchFn } = fakeGreenhouse();
    const jobs = await fetchJobs("acme", "Acme", fetchFn, want);
    expect(calls[0]).toBe("https://boards-api.greenhouse.io/v1/boards/acme/jobs");   // no ?content=true
    expect(calls.slice(1).sort()).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs/1", "https://boards-api.greenhouse.io/v1/boards/acme/jobs/4"]);
    expect(jobs.map((j) => j.externalId)).toEqual(["1", "4"]);
    expect(jobs[0].description).toContain("Build React apps");
    expect(jobs[1].description).toBe("");                                             // detail failed: still listed
  });

  it("your own companies still get every job with descriptions in one call", async () => {
    const { calls, fetchFn } = fakeGreenhouse();
    const r = await collect([{ name: "Acme", ats: "greenhouse", board: "acme" }], fetchFn, want);
    expect(calls).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true"]);
    expect(r.jobs).toHaveLength(4);
  });

  it("auto-discovered companies go through the light path", async () => {
    const { calls, fetchFn } = fakeGreenhouse();
    const r = await collect([{ name: "Acme", ats: "greenhouse", board: "acme", discovered: true }], fetchFn, want);
    expect(calls[0]).not.toContain("content=true");
    expect(r.jobs.map((j) => j.title)).toEqual(["Software Engineer", "Frontend Engineer"]);
  });
});

describe("reusing the last collection", () => {
  it("doesn't download a description it already has", async () => {
    const { calls, fetchFn } = fakeGreenhouse();
    const before = { source: "greenhouse" as const, externalId: "1", company: "Acme", title: "Old title", location: "Old", remote: false, url: "https://x/1", description: "Saved description", postedAt: null };
    const known = (source: string, id: string) => (source === "greenhouse" && id === "1" ? before : undefined);
    const r = await collect([{ name: "Acme", ats: "greenhouse", board: "acme", discovered: true }], fetchFn, want, known);
    expect(calls.filter((c) => /\/jobs\/\d+$/.test(c))).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs/4"]); // only the new one
    const reused = r.jobs.find((j) => j.externalId === "1")!;
    expect(reused.description).toBe("Saved description");
    expect(reused.title).toBe("Software Engineer");        // title/location/date still from today's list
    expect(reused.postedAt).toEqual(new Date(listed.jobs[0].first_published!));
  });

  it("your own companies always come fresh (one call each anyway)", async () => {
    const { calls, fetchFn } = fakeGreenhouse();
    const known = () => ({ source: "greenhouse" as const, externalId: "1", company: "Acme", title: "x", location: "", remote: false, url: "", description: "old", postedAt: null });
    await collect([{ name: "Acme", ats: "greenhouse", board: "acme" }], fetchFn, want, known);
    expect(calls).toEqual(["https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true"]);
  });
});
