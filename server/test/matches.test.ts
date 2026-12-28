import { describe, expect, it } from "vitest";
import { buildMatches, parseFilterOptions, sortMatches, DEFAULT_OPTIONS, type FilterOptions, type Match } from "../src/matches.js";

const opts = (o: Partial<FilterOptions>): FilterOptions => ({ ...DEFAULT_OPTIONS, ...o });
import type { Job } from "../src/models.js";

const job = (id: string, title: string, location: string, company = "Palantir"): Job => ({
  source: "lever", externalId: id, company, title, location,
  remote: false, url: `https://jobs.example/${id}`, description: "", postedAt: null,
});

describe("buildMatches grouping", () => {
  it("merges the same job posted in several cities into one row", () => {
    const res = buildMatches([
      job("1", "Software Engineer, New Grad", "New York, NY"),
      job("2", "Software Engineer, New Grad", "Denver, CO"),
      job("3", "software engineer,  new grad", "Washington, D.C."), // different case and spacing
    ], 1);
    expect(res.matches).toHaveLength(1);
    expect(res.matches[0].locations).toEqual(["New York, NY", "Denver, CO", "Washington, D.C."]);
    expect(res.matches[0].postings.map((p) => p.url)).toEqual([
      "https://jobs.example/1", "https://jobs.example/2", "https://jobs.example/3",
    ]);
    expect(res.funnel).toMatchObject({ collected: 3, eligible: 1 });
  });

  it("keeps different titles or companies as separate rows", () => {
    const res = buildMatches([
      job("1", "Software Engineer, New Grad", "New York, NY"),
      job("2", "Software Engineer, New Grad - Production Infrastructure", "New York, NY"),
      job("3", "Software Engineer, New Grad", "New York, NY", "Stripe"),
    ], 2);
    expect(res.matches).toHaveLength(3);
  });
});

describe("allJobs stages", () => {
  it("records how far each job got", () => {
    const res = buildMatches([
      job("1", "Software Engineer, New Grad", "New York, NY"),
      job("2", "Senior Software Engineer", "New York, NY"),
      job("3", "Account Executive", "New York, NY"),
    ], 1);
    const stages = Object.fromEntries((res.allJobs ?? []).map((j) => [j.id, j.stage]));
    expect(stages).toEqual({ "lever:1": "shortlisted", "lever:2": "blocked", "lever:3": "filtered" });
  });
});

describe("filter options (dropdowns + pills)", () => {
  const jobs = [
    job("1", "Software Engineer, New Grad", "New York, NY"),
    job("2", "Senior Software Engineer", "New York, NY"),
    job("3", "Software Engineer", "London, UK"),
    job("4", "Software Engineer II", "Austin, TX"),
    job("5", "Software Engineering Intern", "Austin, TX"),
  ];
  const ids = (o: Partial<FilterOptions>) => buildMatches(jobs, 1, [], opts(o)).matches.map((m) => m.id);

  it("default (entry level, US): only the new grad role", () => {
    expect(buildMatches(jobs, 1).matches.map((m) => m.id)).toEqual(["lever:1"]);
  });

  it("picking levels adds those jobs and tags them", () => {
    expect(ids({ levels: ["entry", "mid"] })).toEqual(["lever:1", "lever:4"]);
    expect(ids({ levels: ["internship"] })).toEqual(["lever:5"]);
    const res = buildMatches(jobs, 1, [], opts({ levels: ["experienced"] }));
    expect(res.matches[0].reasons).toContain("experienced level");
  });

  it("countries: picking the UK shows the London role", () => {
    expect(ids({ countries: ["United Kingdom"] })).toEqual(["lever:3"]);
    expect(ids({ countries: ["United States", "United Kingdom"] })).toEqual(["lever:1", "lever:3"]);
  });

  it("lists every country found, with counts", () => {
    expect(buildMatches(jobs, 1).countryCounts).toEqual([
      { name: "United States", count: 4 },
      { name: "United Kingdom", count: 1 },
    ]);
  });

  it("years decide the level when the title doesn't", () => {
    const three = { ...job("6", "Software Engineer", "Austin, TX"), description: "Requires 3+ years of experience." };
    const six = { ...job("7", "Software Engineer", "Austin, TX"), description: "6+ years required." };
    expect(buildMatches([three, six], 1, [], opts({ levels: ["mid"] })).matches.map((m) => m.id)).toEqual(["lever:6"]);
  });

  it("work type: remote / hybrid / on-site", () => {
    const remote = { ...job("8", "Software Engineer", "Remote - US"), remote: true };
    const hybrid = job("9", "Software Engineer (Hybrid)", "Boston, MA");
    const onsite = job("10", "Software Engineer", "Boston, MA");
    const only = (workTypes: FilterOptions["workTypes"]) =>
      buildMatches([remote, hybrid, onsite], 1, [], opts({ workTypes })).matches.map((m) => m.id);
    expect(only(["remote"])).toEqual(["lever:8"]);
    expect(only(["hybrid"])).toEqual(["lever:9"]);
    expect(only(["onsite"])).toEqual(["lever:10"]);
  });

  it("date posted: hides older jobs and jobs with no date", () => {
    const now = Date.now();
    // different titles, so they aren't grouped into one row
    const fresh = { ...job("11", "Software Engineer, Payments", "Austin, TX"), postedAt: new Date(now - 2 * 3_600_000) };
    const old = { ...job("12", "Software Engineer, Search", "Austin, TX"), postedAt: new Date(now - 10 * 86_400_000) };
    const undated = job("13", "Software Engineer, Ads", "Austin, TX");
    expect(buildMatches([fresh, old, undated], 1, [], opts({ postedWithinHours: 168 })).matches.map((m) => m.id)).toEqual(["lever:11"]);
    expect(buildMatches([fresh, old, undated], 1, [], opts({ postedWithinHours: null })).matches).toHaveLength(3);
  });
});

describe("roles dropdown", () => {
  const jobs = [
    job("1", "Software Engineer", "Austin, TX"),
    job("2", "Data Analyst", "Austin, TX"),
    job("3", "Account Executive", "Austin, TX"),
    job("4", "Product Designer", "Austin, TX"),
  ];
  const ids = (o: Partial<FilterOptions>) => buildMatches(jobs, 1, [], opts(o)).matches.map((m) => m.id);

  it("default shows software and data roles only", () => {
    expect(ids({})).toEqual(["lever:1", "lever:2"]);
  });
  it("show only: just the picked roles", () => {
    expect(ids({ roles: ["Design (UX/UI)"] })).toEqual(["lever:4"]);
  });
  it("hide: everything except the picked roles", () => {
    expect(ids({ roles: ["Sales & BD"], roleMode: "hide" })).toEqual(["lever:1", "lever:2", "lever:4"]);
  });
  it("counts jobs per role", () => {
    const counts = buildMatches(jobs, 1).roleCounts.filter((r) => r.count > 0);
    expect(counts).toEqual([
      { name: "Software Engineering", count: 1 },
      { name: "Data Engineering & Analytics", count: 1 },
      { name: "Design (UX/UI)", count: 1 },
      { name: "Sales & BD", count: 1 },
    ]);
  });
});

describe("parseFilterOptions", () => {
  it("reads the URL and ignores unknown values", () => {
    expect(parseFilterOptions({
      levels: "mid,entry,wizard", countries: "United States,Canada", workTypes: "remote,beach",
      posted: "168", off: "role,sponsorship,nonsense,level", roles: "Sales & BD,Wizardry", roleMode: "hide",
    })).toEqual({
      levels: ["entry", "mid"], countries: ["Canada", "United States"], workTypes: ["remote"],
      postedWithinHours: 168, roles: ["Sales & BD"], roleMode: "hide", off: ["level", "role", "sponsorship"], // any filter can be switched off ("Any")
    });
    expect(parseFilterOptions({ posted: "5" })).toEqual(DEFAULT_OPTIONS);
  });
});

describe("Any filters and server-side sorting", () => {
  it("shows every job when every filter is set to Any", () => {
    const jobs = [
      job("1", "Senior Staff Engineer", "Berlin, Germany"),
      job("2", "Account Executive", "London, UK"),
      job("3", "Software Engineer I", "Austin, TX"),
    ];
    const all = buildMatches(jobs, 3, [], { ...DEFAULT_OPTIONS, off: ["level", "location", "worktype", "role", "clearance", "sponsorship"] });
    expect(all.matches).toHaveLength(3);
    expect(buildMatches(jobs, 3, [], DEFAULT_OPTIONS).matches.length).toBeLessThan(3);
  });

  it("sorts Strong & newest across the whole list", () => {
    const m = (id: string, fit: "strong" | "good" | "possible" | undefined, day: number | null) =>
      ({ id, fit, postedAt: day === null ? null : `2026-12-${String(day).padStart(2, "0")}T00:00:00Z` }) as unknown as Match;
    const list = [m("a", "good", 27), m("b", "strong", 20), m("c", "strong", 26), m("d", undefined, 28), m("e", "strong", null)];
    expect(sortMatches(list, "strongNew").map((x) => x.id)).toEqual(["c", "b", "e", "a", "d"]);
    expect(sortMatches(list, "newest").map((x) => x.id)).toEqual(["d", "a", "c", "b", "e"]);
    expect(sortMatches(list, "fit")).toBe(list);
  });
});
