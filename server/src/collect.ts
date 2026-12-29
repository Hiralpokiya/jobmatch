// Collects jobs from every company in companies.json.
// Run: npm run collect
import { readFile } from "node:fs/promises";
import type { Fetcher, Job, Known, Want } from "./models.js";
import * as greenhouse from "./sources/greenhouse.js";
import * as lever from "./sources/lever.js";
import * as ashby from "./sources/ashby.js";
import * as smartrecruiters from "./sources/smartrecruiters.js";
import * as workable from "./sources/workable.js";
import * as workday from "./sources/workday.js";
import { resetWorkday } from "./sources/workday.js";
import { evaluate } from "./filters.js";
import { mapLimit } from "./limit.js";

export interface Company {
  name: string;
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workable" | "workday";
  board: string;
  discovered?: boolean; // found through the SimplifyJobs lists (not in companies.json)
}

// For auto-discovered companies we keep only recent tech jobs: their full boards can be huge
// (thousands of sales, ops... roles), and a small server can't hold them all.
export type Keep = Want;

const FETCHERS: Record<Company["ats"], Fetcher> = {
  greenhouse: greenhouse.fetchJobs,
  lever: lever.fetchJobs,
  ashby: ashby.fetchJobs,
  smartrecruiters: smartrecruiters.fetchJobs,
  workable: workable.fetchJobs,
  workday: workday.fetchJobs,
};

const BOARDS_AT_ONCE = 4; // 4 company boards at the same time (each full board is a big download; memory is tight)

export interface Timing {
  name: string;
  ms: number;
  jobs: number;
}

// One failing company must not stop the whole run, so errors are collected, not thrown.
const DISCOVERED_AT_ONCE = 3; // auto-discovered boards are many and some are big: fewer at a time saves memory

// One failing company must not stop the whole run, so errors are collected, not thrown.
// Your companies (companies.json) come first, all their jobs. Then auto-discovered ones, only the jobs `keep` wants.
export async function collect(companies: Company[], fetchFn: typeof fetch = fetch, keep?: Keep, known?: Known) {
  resetWorkday();
  const run = (c: Company) => async () => {
    const start = Date.now();
    try {
      const want = keep && c.discovered ? keep : undefined;
      const all = await FETCHERS[c.ats](c.board, c.name, fetchFn, want, want ? known : undefined);
      const found = want ? all.filter(want) : all;
      return { jobs: found, error: null as string | null, timing: { name: c.name, ms: Date.now() - start, jobs: found.length } };
    } catch (err) {
      return { jobs: [] as Job[], error: `${c.name}: ${(err as Error).message}`, timing: { name: c.name, ms: Date.now() - start, jobs: 0 } };
    }
  };
  const ours = await mapLimit(companies.filter((c) => !c.discovered), BOARDS_AT_ONCE, (c) => run(c)());
  // Workday companies one at a time (Workday requests are spaced out anyway, and refusals must be
  // counted before the next company is asked), next to the other discovered boards.
  const discovered = companies.filter((c) => c.discovered);
  const [boards, workdays] = await Promise.all([
    mapLimit(discovered.filter((c) => c.ats !== "workday"), DISCOVERED_AT_ONCE, (c) => run(c)()),
    mapLimit(discovered.filter((c) => c.ats === "workday"), 1, (c) => run(c)()),
  ]);
  const results = [...ours, ...boards, ...workdays];
  return {
    jobs: results.flatMap((r) => r.jobs),
    errors: results.flatMap((r) => (r.error ? [r.error] : [])),
    timings: results.map((r) => r.timing) as Timing[],
  };
}

// Many companies failing the same way ("Plexus: HTTP 429; SOTI: HTTP 429; ...") become one line:
// "57 companies: HTTP 429 (too many requests), e.g. Plexus, SOTI, Genentech".
const MEANING: Record<string, string> = {
  "HTTP 429": "too many requests",
  "HTTP 403": "refused",
  "HTTP 404": "board not found",
  "HTTP 503": "site temporarily down",
  "fetch failed": "couldn't connect",
};
export function summarizeErrors(errors: string[]): string[] {
  const byProblem = new Map<string, string[]>();
  const other: string[] = [];
  for (const e of errors) {
    const at = e.indexOf(": ");
    if (at < 0) {
      other.push(e);
      continue;
    }
    const problem = e.slice(at + 2).replace(/^(Greenhouse|Lever|Ashby|SmartRecruiters|Workable) [^:]+: /, "");
    const names = byProblem.get(problem) ?? [];
    if (!names.includes(e.slice(0, at))) names.push(e.slice(0, at)); // one company, several career sites
    byProblem.set(problem, names);
  }
  const lines = [...byProblem].map(([problem, names]) => {
    const label = MEANING[problem] ? `${problem} (${MEANING[problem]})` : problem;
    if (names.length < 3) return names.map((n) => `${n}: ${label}`).join("; ");
    return `${names.length} companies: ${label}, e.g. ${names.slice(0, 3).join(", ")}`;
  });
  return [...lines, ...other];
}

// Only runs when this file is executed directly (npm run collect), not when imported by tests.
if (import.meta.url === `file://${process.argv[1]}`) {
  const companies: Company[] = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
  const { jobs, errors } = await collect(companies);
  const eligible = jobs.filter((j) => evaluate(j).eligible);
  console.log(`Fetched ${jobs.length} jobs from ${companies.length} companies; ${eligible.length} eligible.`);
  for (const j of eligible) {
    console.log(`  ${j.company.padEnd(14)} ${j.title.padEnd(55)} ${evaluate(j).reasons.join(", ")}`);
  }
  for (const e of errors) console.error(`  ! ${e}`);
}