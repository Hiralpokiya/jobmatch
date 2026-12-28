// Greenhouse public job board API
// GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
import type { Fetcher, Job } from "../models.js";
import { htmlToReadableText, looksRemote } from "../text.js";
import { mapLimit } from "../limit.js";

// Only the fields we use. TypeScript checks we read them correctly.
interface GreenhouseJob {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  updated_at?: string;
  first_published?: string; // not on every board; we fall back to updated_at
  content?: string;
}
interface GreenhouseResponse {
  jobs: GreenhouseJob[];
}

// Pure function: JSON in, Jobs out. Easy to test with saved JSON.
export function normalize(company: string, payload: GreenhouseResponse): Job[] {
  return payload.jobs.map((item) => {
    const location = item.location?.name ?? "";
    return {
      source: "greenhouse",
      externalId: String(item.id),
      company,
      title: item.title.trim(),
      location,
      remote: looksRemote(location),
      url: item.absolute_url,
      description: htmlToReadableText(item.content),
      // first_published = when it went live; updated_at changes on any edit, so it's only a fallback
      postedAt: item.first_published ? new Date(item.first_published) : item.updated_at ? new Date(item.updated_at) : null,
    };
  });
}

const MAX_DETAILS = 40;

// The network part. `fetchFn` is injectable so tests can pass a fake.
// Without `want`: one call with every description (?content=true), as before.
// With `want` (auto-discovered companies): the list without descriptions (small), then a description
// for each wanted job, at most 40, 4 at a time. A big board's full download can be tens of MB.
export const fetchJobs: Fetcher = async (board, company, fetchFn = fetch, want, known) => {
  const base = `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`;
  const res = await fetchFn(want ? base : `${base}?content=true`, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`Greenhouse ${board}: HTTP ${res.status}`);
  const listed = normalize(company, (await res.json()) as GreenhouseResponse);
  if (!want) return listed;
  const chosen = listed.filter(want).slice(0, MAX_DETAILS);
  return mapLimit(chosen, 4, async (job) => {
    const before = known?.("greenhouse", job.externalId);
    if (before?.description) return { ...before, title: job.title, location: job.location, postedAt: job.postedAt ?? before.postedAt };
    try {
      const one = await fetchFn(`${base}/${job.externalId}`, { signal: AbortSignal.timeout(20_000) });
      if (!one.ok) return job;
      const [full] = normalize(company, { jobs: [(await one.json()) as GreenhouseJob] });
      return { ...full, postedAt: full.postedAt ?? job.postedAt };
    } catch {
      return job; // listed without a description rather than not at all
    }
  });
};
