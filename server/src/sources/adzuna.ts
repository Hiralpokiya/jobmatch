// Adzuna job search API (free developer key: developer.adzuna.com)
// GET https://api.adzuna.com/v1/api/jobs/us/search/{page}?app_id=&app_key=&what=&results_per_page=50&max_days_old=30
// Unlike the job-board adapters, this searches across many companies. Keys come from jobmatch/.env.
// Note: Adzuna only returns the first part of each description, so "no sponsorship" or
// "5+ years" written further down a posting can be missed. Always read the full posting.
import type { Job } from "../models.js";
import { htmlToReadableText, looksRemote } from "../text.js";
import { mapLimit } from "../limit.js";

export interface AdzunaSearch {
  what: string;    // e.g. "software engineer"
  where?: string;  // e.g. "California" (empty = anywhere in the US)
}
export interface AdzunaKeys {
  appId: string;
  appKey: string;
}

interface AdzunaResult {
  id: string;
  title: string;
  description?: string;
  redirect_url: string;
  created?: string;
  company?: { display_name?: string };
  location?: { display_name?: string; area?: string[] };
}
interface AdzunaResponse {
  count?: number;
  results: AdzunaResult[];
}

const PER_PAGE = 50;
const PAGES = 2;          // 2 pages x 50 = up to 100 jobs per search
const MAX_DAYS_OLD = 30;  // fresh postings only

// Adzuna wraps matched words in <strong>; titles sometimes too.
const clean = (s?: string) => htmlToReadableText(s ?? "").replace(/\s+/g, " ").trim();

export function normalize(payload: AdzunaResponse): Job[] {
  return payload.results.map((r) => {
    const area = r.location?.area ?? [];
    // area is ["US", "California", "Orange County", "Irvine"]: keep the city + state + country
    const location = area.length > 1 ? [area[area.length - 1], area[1], "USA"].filter((v, i, a) => a.indexOf(v) === i).join(", ") : r.location?.display_name ?? "";
    return {
      source: "adzuna",
      externalId: String(r.id),
      company: clean(r.company?.display_name) || "Unknown company",
      title: clean(r.title),
      location,
      remote: looksRemote(`${r.title} ${location} ${r.description ?? ""}`),
      url: r.redirect_url,
      description: clean(r.description),
      postedAt: r.created ? new Date(r.created) : null,
    };
  });
}

export async function search(s: AdzunaSearch, keys: AdzunaKeys, fetchFn: typeof fetch = fetch): Promise<Job[]> {
  const jobs: Job[] = [];
  for (let page = 1; page <= PAGES; page++) {
    const params = new URLSearchParams({
      app_id: keys.appId,
      app_key: keys.appKey,
      what: s.what,
      results_per_page: String(PER_PAGE),
      max_days_old: String(MAX_DAYS_OLD),
      sort_by: "date",
      "content-type": "application/json",
    });
    if (s.where) params.set("where", s.where);
    const res = await fetchFn(`https://api.adzuna.com/v1/api/jobs/us/search/${page}?${params}`);
    if (res.status === 401 || res.status === 403) throw new Error("Adzuna: key rejected. Check ADZUNA_APP_ID and ADZUNA_APP_KEY in .env");
    if (res.status === 429) throw new Error("Adzuna: daily request limit reached, try again tomorrow");
    if (!res.ok) throw new Error(`Adzuna "${s.what}": HTTP ${res.status}`);
    const batch = normalize((await res.json()) as AdzunaResponse);
    jobs.push(...batch);
    if (batch.length < PER_PAGE) break; // no more pages
  }
  return jobs;
}

// Runs every search, drops duplicates (the same job can match several searches), and keeps going if one fails.
export async function collectAdzuna(searches: AdzunaSearch[], keys: AdzunaKeys, fetchFn: typeof fetch = fetch) {
  const byId = new Map<string, Job>();
  const errors: string[] = [];
  // 3 searches at a time; a rejected key or used-up limit fails every search the same way, so report it once.
  const results = await mapLimit(searches, 3, (s) => search(s, keys, fetchFn).then((jobs) => ({ jobs, error: null as string | null }), (err: Error) => ({ jobs: [] as Job[], error: err.message })));
  for (const r of results) {
    for (const job of r.jobs) byId.set(job.externalId, job);
    if (r.error && !errors.includes(r.error)) errors.push(r.error);
  }
  return { jobs: [...byId.values()], errors };
}
