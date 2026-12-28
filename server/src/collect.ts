// Collects jobs from every company in companies.json.
// Run: npm run collect
import { readFile } from "node:fs/promises";
import type { Fetcher, Job } from "./models.js";
import * as greenhouse from "./sources/greenhouse.js";
import * as lever from "./sources/lever.js";
import * as ashby from "./sources/ashby.js";
import * as smartrecruiters from "./sources/smartrecruiters.js";
import * as workable from "./sources/workable.js";
import * as workday from "./sources/workday.js";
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
export type Keep = (job: Job, company: Company) => boolean;

const FETCHERS: Record<Company["ats"], Fetcher> = {
  greenhouse: greenhouse.fetchJobs,
  lever: lever.fetchJobs,
  ashby: ashby.fetchJobs,
  smartrecruiters: smartrecruiters.fetchJobs,
  workable: workable.fetchJobs,
  workday: workday.fetchJobs,
};

const BOARDS_AT_ONCE = 8; // fetch 8 company boards at the same time instead of one by one

export interface Timing {
  name: string;
  ms: number;
  jobs: number;
}

// One failing company must not stop the whole run, so errors are collected, not thrown.
export async function collect(companies: Company[], fetchFn: typeof fetch = fetch, keep?: Keep) {
  const results = await mapLimit(companies, BOARDS_AT_ONCE, async (c) => {
    const start = Date.now();
    try {
      const all = await FETCHERS[c.ats](c.board, c.name, fetchFn);
      const found = keep && c.discovered ? all.filter((j) => keep(j, c)) : all;
      return { jobs: found, error: null as string | null, timing: { name: c.name, ms: Date.now() - start, jobs: found.length } };
    } catch (err) {
      return { jobs: [], error: `${c.name}: ${(err as Error).message}`, timing: { name: c.name, ms: Date.now() - start, jobs: 0 } };
    }
  });
  return {
    jobs: results.flatMap((r) => r.jobs),
    errors: results.flatMap((r) => (r.error ? [r.error] : [])),
    timings: results.map((r) => r.timing) as Timing[],
  };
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