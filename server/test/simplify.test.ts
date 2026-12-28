import { describe, expect, it } from "vitest";
import { atsFromUrl, discoverBoards, openEntries, toJobs, type SimplifyEntry } from "../src/sources/simplify.js";
import { collect, type Company } from "../src/collect.js";
import { evaluate } from "../src/filters.js";

const NOW = Date.parse("2026-12-28T00:00:00Z");
const day = (d: number) => Math.floor((NOW - d * 86_400_000) / 1000);
const entry = (over: Partial<SimplifyEntry>): SimplifyEntry => ({
  id: "x", company_name: "Acme ", title: "Software Engineer, New Grad", locations: ["Austin, TX"], url: "https://acme.wd1.myworkdayjobs.com/x",
  date_posted: day(1), active: true, is_visible: true, sponsorship: "Other", ...over,
});
const NEWGRAD = { name: "New grad", kind: "newgrad" as const, url: "u" };
const INTERN = { name: "Interns", kind: "internship" as const, url: "u" };

describe("SimplifyJobs lists", () => {
  it("keeps only open, visible, recent entries", () => {
    const list = [entry({ id: "a" }), entry({ id: "b", active: false }), entry({ id: "c", is_visible: false }), entry({ id: "d", date_posted: day(45) })];
    expect(openEntries(list, 30, NOW).map((e) => e.id)).toEqual(["a"]);
  });

  it("turns entries into jobs, with the posting date and sponsorship as the visa rules expect", () => {
    const [noSponsor, citizen, intern] = toJobs([
      entry({ id: "1", sponsorship: "Does Not Offer Sponsorship" }),
      entry({ id: "2", sponsorship: "U.S. Citizenship is Required", locations: ["Remote in USA"] }),
      entry({ id: "3", title: "Software Engineering", terms: ["Summer 2027"] }),
    ], INTERN);
    expect(noSponsor).toMatchObject({ source: "simplify", company: "Acme", postedAt: new Date(day(1) * 1000) });
    expect(evaluate(noSponsor).failed.map((f) => f.rule)).toContain("sponsorship");
    expect(evaluate(citizen).failed.map((f) => f.rule)).toContain("clearance");
    expect(citizen.remote).toBe(true);
    expect(intern.title).toBe("Software Engineering Intern");            // internship list: say so in the title
    expect(evaluate(intern).level).toBe("internship");
    expect(toJobs([entry({ title: "Data Engineer I" })], NEWGRAD)[0].title).toBe("Data Engineer I");
  });

  it("reads company boards from job links", () => {
    expect(atsFromUrl("https://job-boards.greenhouse.io/torcrobotics/jobs/8492425002")).toEqual({ ats: "greenhouse", board: "torcrobotics", jobId: "8492425002" });
    expect(atsFromUrl("https://boards.greenhouse.io/embed/job_app?for=Stripe&token=123")).toEqual({ ats: "greenhouse", board: "stripe", jobId: "123" });
    expect(atsFromUrl("https://jobs.lever.co/whoop/3b167cf6-a220/apply")).toEqual({ ats: "lever", board: "whoop", jobId: "3b167cf6-a220" });
    expect(atsFromUrl("https://jobs.ashbyhq.com/Ramp/abc-123")).toEqual({ ats: "ashby", board: "ramp", jobId: "abc-123" });
    expect(atsFromUrl("https://job-boards.eu.greenhouse.io/agency/jobs/1")).toBeNull();   // EU region: different API
    expect(atsFromUrl("https://acme.wd1.myworkdayjobs.com/en-US/Careers/job/Austin-TX/Software-Engineer_R1")).toEqual({ ats: "workday", board: "acme.wd1/Careers", jobId: "Software-Engineer_R1" });
    expect(atsFromUrl("https://acme.icims.com/jobs/1")).toBeNull();
  });

  it("discovers new companies, newest first, skipping ones we already collect", () => {
    const known: Company[] = [{ name: "Robinhood", ats: "greenhouse", board: "robinhood" }];
    const found = discoverBoards([
      entry({ company_name: "Robinhood", url: "https://boards.greenhouse.io/robinhood/jobs/1", date_posted: day(1) }),
      entry({ company_name: "Ramp", url: "https://jobs.ashbyhq.com/ramp/1", date_posted: day(5) }),
      entry({ company_name: "Ramp", url: "https://jobs.ashbyhq.com/ramp/2", date_posted: day(2) }),
      entry({ company_name: "Whoop", url: "https://jobs.lever.co/whoop/1", date_posted: day(1) }),
    ], known);
    expect(found).toEqual([
      { name: "Whoop", ats: "lever", board: "whoop", discovered: true },
      { name: "Ramp", ats: "ashby", board: "ramp", discovered: true },
    ]);
    expect(discoverBoards([entry({ url: "https://jobs.lever.co/a/1" }), entry({ url: "https://jobs.lever.co/b/1" })], [], 1)).toHaveLength(1);
  });

  it("keeps only the chosen jobs from auto-discovered boards", async () => {
    const lever = [
      { id: "1", text: "Software Engineer", hostedUrl: "https://jobs.lever.co/whoop/1", createdAt: NOW, categories: { location: "Boston, MA" }, descriptionPlain: "" },
      { id: "2", text: "Account Executive", hostedUrl: "https://jobs.lever.co/whoop/2", createdAt: NOW, categories: { location: "Boston, MA" }, descriptionPlain: "" },
    ];
    const fetchFn = (async () => new Response(JSON.stringify(lever))) as unknown as typeof fetch;
    const keepTech = (j: { title: string }) => j.title.includes("Engineer");
    const ours = await collect([{ name: "Whoop", ats: "lever", board: "whoop" }], fetchFn, keepTech);
    const discovered = await collect([{ name: "Whoop", ats: "lever", board: "whoop", discovered: true }], fetchFn, keepTech);
    expect(ours.jobs).toHaveLength(2);        // companies.json: everything, as before
    expect(discovered.jobs.map((j) => j.title)).toEqual(["Software Engineer"]);
  });
});

describe("streaming the big list files", () => {
  const entries = [
    { id: "1", title: 'Engineer {Platform} "Core"', company_name: "A\\B }{", url: "u1", active: true },
    { id: "2", title: "Data [ML] Engineer", company_name: "Ünïcödé Co", url: "u2", active: false, locations: ["NYC", "SF"] },
    { id: "3", title: "SWE", company_name: "C", url: "u3", nested: { a: { b: "}" } }, active: true },
  ];
  const text = JSON.stringify(entries, null, 2);

  it("finds every object, wherever the chunks are cut", async () => {
    const { ArrayStream } = await import("../src/sources/simplify.js");
    for (let cut = 1; cut < text.length; cut += 1) {
      const got: unknown[] = [];
      const p = new ArrayStream((raw) => got.push(JSON.parse(raw)));
      p.push(text.slice(0, cut));
      p.push(text.slice(cut));
      expect(got).toEqual(entries);
      expect(p.sawArray).toBe(true);
    }
  });

  it("keeps only what's asked, from a streamed response", async () => {
    const { fetchList } = await import("../src/sources/simplify.js");
    const bytes = new TextEncoder().encode(text);
    const body = new ReadableStream({ start(c) { for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7)); c.close(); } });
    const fetchFn = (async () => new Response(body)) as unknown as typeof fetch;
    const kept = await fetchList({ name: "L", kind: "newgrad", url: "x" }, fetchFn, (e) => e.active !== false);
    expect(kept.map((e) => e.id)).toEqual(["1", "3"]);
    const bad = (async () => new Response('{"error":"nope"}')) as unknown as typeof fetch;
    await expect(fetchList({ name: "L", kind: "newgrad", url: "x" }, bad)).rejects.toThrow("unexpected format");
  });
});
