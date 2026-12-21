// Ashby public job board API
// GET https://api.ashbyhq.com/posting-api/job-board/{board}
import type { Fetcher, Job } from "../models.js";
import { looksRemote } from "../text.js";

interface AshbyJob {
  id: string;
  title: string;
  location?: string;
  isRemote?: boolean;
  jobUrl: string;
  descriptionPlain?: string;
  publishedAt?: string;
}

export function normalize(company: string, payload: { jobs: AshbyJob[] }): Job[] {
  return payload.jobs.map((item) => {
    const location = item.location ?? "";
    return {
      source: "ashby",
      externalId: item.id,
      company,
      title: item.title.trim(),
      location,
      remote: item.isRemote === true || looksRemote(location),
      url: item.jobUrl,
      description: (item.descriptionPlain ?? "").trim(),
      postedAt: item.publishedAt ? new Date(item.publishedAt) : null,
    };
  });
}

export const fetchJobs: Fetcher = async (board, company, fetchFn = fetch) => {
  const res = await fetchFn(`https://api.ashbyhq.com/posting-api/job-board/${board}`);
  if (!res.ok) throw new Error(`Ashby ${board}: HTTP ${res.status}`);
  return normalize(company, (await res.json()) as { jobs: AshbyJob[] });
};