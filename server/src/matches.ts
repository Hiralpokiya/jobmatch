// Turns collected jobs into what the dashboard shows: funnel counts + the eligible list.
import { evaluate } from "./filters.js";
import type { Job } from "./models.js";

// Reasons that come from the "level and visa" rules (the first funnel step).
const LEVEL_AND_VISA = ["senior title", "internship", "requires security clearance",
  "requires US citizenship", "states no visa sponsorship", "asks for"];

export interface Match {
  id: string;            // source + externalId, unique across platforms
  company: string;
  title: string;
  location: string;
  remote: boolean;
  url: string;
  postedAt: string | null;
  reasons: string[];
  score?: number;        // similarity to the resume (week 2), higher = better fit
  fit?: "strong" | "good" | "possible"; // score shown as a label, relative to today's list
}

export interface MatchesResponse {
  funnel: { collected: number; passedLevelAndVisa: number; eligible: number };
  companies: number;
  matches: Match[];
  errors: string[];
  scored: boolean;       // false when no OpenAI key is set
  updatedAt: string;
}

export function buildMatches(jobs: Job[], companies: number, errors: string[] = []): MatchesResponse {
  let passedLevelAndVisa = 0;
  const matches: Match[] = [];

  for (const job of jobs) {
    const result = evaluate(job);
    const blockedEarly = result.reasons.some((r) => LEVEL_AND_VISA.some((p) => r.startsWith(p)));
    if (!blockedEarly || result.eligible) passedLevelAndVisa++;
    if (result.eligible) {
      matches.push({
        id: `${job.source}:${job.externalId}`,
        company: job.company,
        title: job.title,
        location: job.location,
        remote: job.remote,
        url: job.url,
        postedAt: job.postedAt ? job.postedAt.toISOString() : null,
        reasons: result.reasons.length ? result.reasons : ["passes all rules"],
      });
    }
  }

  return {
    funnel: { collected: jobs.length, passedLevelAndVisa, eligible: matches.length },
    companies,
    matches,
    errors,
    scored: false,
    updatedAt: new Date().toISOString(),
  };
}
