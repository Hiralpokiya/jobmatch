// Collects jobs from every company in companies.json.
// Run: npm run collect
import { readFile } from "node:fs/promises";
import type { Fetcher, Job } from "./models.js";
import * as greenhouse from "./sources/greenhouse.js";
import * as lever from "./sources/lever.js";
import * as ashby from "./sources/ashby.js";
import * as smartrecruiters from "./sources/smartrecruiters.js";
import * as workable from "./sources/workable.js";
import { evaluate } from "./filters.js";

export interface Company {
  name: string;
  ats: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workable";
  board: string;
}

const FETCHERS: Record<Company["ats"], Fetcher> = {
  greenhouse: greenhouse.fetchJobs,
  lever: lever.fetchJobs,
  ashby: ashby.fetchJobs,
  smartrecruiters: smartrecruiters.fetchJobs,
  workable: workable.fetchJobs,
};

// One failing company must not stop the whole run, so errors are collected, not thrown.
export async function collect(companies: Company[], fetchFn: typeof fetch = fetch) {
  const jobs: Job[] = [];
  const errors: string[] = [];
  for (const c of companies) {
    try {
      jobs.push(...(await FETCHERS[c.ats](c.board, c.name, fetchFn)));
    } catch (err) {
      errors.push(`${c.name}: ${(err as Error).message}`);
    }
  }
  return { jobs, errors };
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