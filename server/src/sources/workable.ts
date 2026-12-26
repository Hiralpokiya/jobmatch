// Workable public job widget API (no key needed)
// GET https://apply.workable.com/api/v1/widget/accounts/{account}?details=true
// One request returns every open job with its description.
import type { Fetcher, Job } from "../models.js";
import { htmlToReadableText, looksRemote } from "../text.js";

interface WorkableJob {
  title: string;
  shortcode: string;
  url?: string;
  application_url?: string;
  published_on?: string;  // "2026-12-01"
  created_at?: string;
  telecommuting?: boolean;
  city?: string;
  state?: string;
  country?: string;       // full name, e.g. "United States"
  description?: string;   // HTML
}
interface WorkableResponse {
  name?: string;
  jobs: WorkableJob[];
}

export function normalize(company: string, account: string, payload: WorkableResponse): Job[] {
  return payload.jobs.map((item) => {
    const location = [item.city, item.state, item.country].filter(Boolean).join(", ");
    const posted = item.published_on ?? item.created_at;
    return {
      source: "workable",
      externalId: item.shortcode,
      company,
      title: item.title.trim(),
      location,
      remote: !!item.telecommuting || looksRemote(location),
      url: item.url ?? `https://apply.workable.com/${account}/j/${item.shortcode}/`,
      description: htmlToReadableText(item.description),
      postedAt: posted ? new Date(posted) : null,
    };
  });
}

export const fetchJobs: Fetcher = async (board, company, fetchFn = fetch) => {
  const res = await fetchFn(`https://apply.workable.com/api/v1/widget/accounts/${board}?details=true`);
  if (!res.ok) throw new Error(`Workable ${board}: HTTP ${res.status}`);
  return normalize(company, board, (await res.json()) as WorkableResponse);
};
