// The live demo's collector, run by the Vercel serverless function (web/api/demo-live.js).
// Same code as your local server, with a time budget: Vercel stops a function after 60 seconds,
// so any board still loading when time runs out is skipped (and listed in `errors`).
import companiesJson from "../companies.json" with { type: "json" };
import searchesJson from "../searches.json" with { type: "json" };
import { collect, type Company } from "./collect.js";
import { collectAdzuna, type AdzunaKeys, type AdzunaSearch } from "./sources/adzuna.js";
import { buildDemoData } from "./demoData.js";

export interface LiveOptions {
  adzuna: AdzunaKeys | null; // from Vercel's environment variables; never sent to the browser
  budgetMs?: number;         // whole collection must finish within this
  fetchFn?: typeof fetch;    // tests pass a fake
}

export async function liveDemo({ adzuna, budgetMs = 40_000, fetchFn = fetch }: LiveOptions) {
  const started = Date.now();
  const deadline = AbortSignal.timeout(budgetMs);
  // Every request stops at the deadline, and no single request may take more than 15 seconds.
  const timed: typeof fetch = (input, init) =>
    fetchFn(input, { ...init, signal: AbortSignal.any([deadline, AbortSignal.timeout(15_000)]) });

  const companies = companiesJson as Company[];
  const [boards, ads] = await Promise.all([
    collect(companies, timed),
    adzuna ? collectAdzuna(searchesJson as AdzunaSearch[], adzuna, timed) : Promise.resolve({ jobs: [], errors: [] }),
  ]);
  const jobs = [...boards.jobs, ...ads.jobs];
  if (jobs.length === 0) throw new Error("No jobs could be collected right now");

  const data = await buildDemoData({
    jobs,
    errors: [...boards.errors, ...ads.errors],
    companies: companies.length,
    searches: adzuna ? (searchesJson as AdzunaSearch[]).length : 0,
    at: Date.now(),
  });
  return { ...data, live: true, tookMs: Date.now() - started, skipped: [...boards.errors, ...ads.errors] };
}
