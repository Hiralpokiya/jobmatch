// Greenhouse public job board API
// GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
import type { Fetcher, Job } from "../models.js";
import { htmlToReadableText, looksRemote } from "../text.js";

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

// The network part. `fetchFn` is injectable so tests can pass a fake.
export const fetchJobs: Fetcher = async (board, company, fetchFn = fetch) => {
  const url = `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`;
  const res = await fetchFn(url);
  if (!res.ok) throw new Error(`Greenhouse ${board}: HTTP ${res.status}`);
  return normalize(company, (await res.json()) as GreenhouseResponse);
};
