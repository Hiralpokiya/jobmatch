// Turns collected jobs into what the dashboard shows: funnel counts + the eligible list.
import { DEFAULT_CRITERIA, LEVELS, LEVEL_AND_VISA_RULES, RULES, WORK_TYPES, evaluate, type Level, type Rule, type WorkType } from "./filters.js";
import type { Job } from "./models.js";
import { ROLE_CATEGORIES, type RoleCategory } from "./roles.js";

// Everything picked in the filter row. These rules can be switched off:
//   clearance + sponsorship together = the "Sponsorship" dropdown ("Needs sponsorship" keeps both on)
// Rules a filter can switch off ("Any"): put the rule in options.off and it isn't applied.
// "posted" has its own "All time" choice (postedWithinHours = null), so it's not listed here.
export const SWITCHABLE: Rule[] = ["level", "location", "worktype", "role", "clearance", "sponsorship"];
export interface FilterOptions {
  levels: Level[];
  countries: string[];
  workTypes: WorkType[];
  postedWithinHours: number | null; // null = all time
  roles: RoleCategory[];
  roleMode: "show" | "hide";
  off: Rule[];
}
export const DEFAULT_OPTIONS: FilterOptions = { ...DEFAULT_CRITERIA, off: [] };
export const POSTED_CHOICES = [6, 24, 168, 336, 720]; // hours: 6h, 24h, 7d, 14d, 30d

// Reads ?levels=entry,mid&countries=United States&workTypes=remote&posted=168&off=role from a URL.
// Unknown values are ignored; empty lists fall back to the defaults.
export function parseFilterOptions(query: Record<string, unknown>): FilterOptions {
  const list = (v: unknown) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const pick = <T extends string>(v: unknown, allowed: readonly T[]) => allowed.filter((a) => list(v).includes(a));
  const levels = pick(query.levels, LEVELS);
  const workTypes = pick(query.workTypes, WORK_TYPES);
  const countries = [...new Set(list(query.countries).map((c) => c.slice(0, 40)))].slice(0, 60).sort();
  const posted = Number(query.posted);
  const roles = pick(query.roles, ROLE_CATEGORIES);
  const off = list(query.off).filter((r): r is Rule => (RULES as readonly string[]).includes(r) && SWITCHABLE.includes(r as Rule));
  return {
    levels: levels.length ? levels : DEFAULT_OPTIONS.levels,
    countries: countries.length ? countries : DEFAULT_OPTIONS.countries,
    workTypes: workTypes.length ? workTypes : DEFAULT_OPTIONS.workTypes,
    postedWithinHours: POSTED_CHOICES.includes(posted) ? posted : null,
    roles: roles.length ? roles : DEFAULT_OPTIONS.roles,
    roleMode: query.roleMode === "hide" ? "hide" : "show",
    off: [...new Set(off)].sort(),
  };
}

export const optionsKey = (o: FilterOptions) =>
  [o.levels.join(","), o.countries.join(","), o.workTypes.join(","), o.postedWithinHours ?? "all", o.roleMode, o.roles.join(","), o.off.join(",")].join("|");

export interface Match {
  id: string;            // source + externalId, unique across platforms
  company: string;
  title: string;
  location: string;      // first location (kept for older code)
  locations: string[];   // every city this same job is posted in
  postings: { location: string; url: string }[]; // one per city, each with its own apply link
  remote: boolean;
  url: string;
  directUrl?: string;    // the company's own posting, when url goes through Adzuna first
  postedAt: string | null;
  reasons: string[];
  level: Level;          // internship / entry / mid / experienced
  workType: WorkType;    // remote / hybrid / onsite
  minYears: number | null; // years the posting asks for, if it says
  role: RoleCategory;
  score?: number;
  percentile?: number;  // 0-100: share of today's matches this job scores above        // combined fit score (similarity + skills), higher = better fit
  similarity?: number;   // raw AI text similarity to the resume
  skills?: { matched: number; total: number; missing: string[]; found?: string[] }; // found = the ones on your resume // the job's known tools vs your resume
  fit?: "strong" | "good" | "possible"; // score shown as a label, relative to today's list
}

// Every collected job and how far it got through the funnel.
//   blocked  = stopped by level/visa rules (senior, clearance, no sponsorship, too many years)
//   filtered = passed level/visa, but not a US software/data role
//   shortlisted = made your list
export type Stage = "blocked" | "filtered" | "shortlisted";
export interface JobRow {
  id: string;
  company: string;
  title: string;
  location: string;
  url: string;
  stage: Stage;
  reasons: string[];
}

export interface MatchesResponse {
  funnel: { collected: number; passedLevelAndVisa: number; eligible: number };
  companies: number;
  searches?: number;     // Adzuna searches run (0 when no keys)
  matches: Match[];
  errors: string[];
  scored: boolean;       // false when no OpenAI key is set
  updatedAt: string;
  allJobs?: JobRow[];    // kept on the server; /api/jobs serves it page by page (too big to send at once)
  filters: FilterOptions; // the rules these results were built with
  countryCounts: { name: string; count: number }[]; // every country in today's jobs, for the dropdown
  roleCounts: { name: string; count: number }[];    // jobs per role category, for the dropdown
  total?: number;        // how many jobs match (when `matches` is one page of them)
  page?: number;
  pageSize?: number;
  pendingScores?: number; // jobs whose match score is still being worked out in the background
  hiddenApplied?: number;  // jobs left out because you already applied to them
  collecting?: boolean;   // a collection is running in the background; check back for new jobs
}

// How the job list is ordered (done on the server so pages are consistent).
//   fit       = best fit first (the ranking order)
//   strongNew = Strong, then Good, then Possible; newest first inside each group
//   newest    = newest first, whatever the match
export type Sort = "fit" | "strongNew" | "newest";
export const parseSort = (v: unknown): Sort => (v === "fit" || v === "newest" ? v : "strongNew");
const FIT_RANK = { strong: 0, good: 1, possible: 2 } as const;

export function sortMatches(matches: Match[], sort: Sort): Match[] {
  if (sort === "fit") return matches;
  const time = (m: Match) => (m.postedAt ? new Date(m.postedAt).getTime() : -Infinity);
  const rank = (m: Match) => (m.fit ? FIT_RANK[m.fit] : 3);
  // Jobs without a date go last; ties keep their best-fit order (sort is stable).
  return [...matches].sort((a, b) => (sort === "strongNew" ? rank(a) - rank(b) : 0) || time(b) - time(a));
}

// Same company + same title = the same job posted in several cities.
// Lowercase and squash spaces so "Software Engineer,  New Grad" matches "software engineer, new grad".
const groupKey = (job: Job) => `${job.company}|${job.title}`.toLowerCase().replace(/\s+/g, " ").trim();

export function buildMatches(
  jobs: Job[],
  companies: number,
  errors: string[] = [],
  options: FilterOptions = DEFAULT_OPTIONS,
): MatchesResponse {
  const off = new Set<Rule>(options.off.filter((r) => SWITCHABLE.includes(r)));
  let passedLevelAndVisa = 0;
  const matches: Match[] = [];
  const byKey = new Map<string, Match>(); // groupKey -> the row we're adding cities to
  const allJobs: JobRow[] = [];
  const countryCount = new Map<string, number>();
  const roleCount = new Map<string, number>();

  for (const job of jobs) {
    const result = evaluate(job, options);
    for (const c of result.countries) countryCount.set(c, (countryCount.get(c) ?? 0) + 1);
    roleCount.set(result.role, (roleCount.get(result.role) ?? 0) + 1);
    const active = result.failed.filter((f) => !off.has(f.rule));  // broken rules that are switched ON
    const ignored = result.failed.filter((f) => off.has(f.rule));  // broken rules you switched OFF
    const eligible = active.length === 0;
    const blockedEarly = active.some((f) => LEVEL_AND_VISA_RULES.includes(f.rule));
    if (!blockedEarly) passedLevelAndVisa++;
    // Kept jobs list the rules they only passed because you switched them off.
    const reasons = eligible
      ? [...ignored.map((f) => `${f.reason} (rule off)`), ...result.reasons.filter((r) => !result.failed.some((f) => f.reason === r))]
      : active.map((f) => f.reason);
    allJobs.push({
      id: `${job.source}:${job.externalId}`,
      company: job.company,
      title: job.title,
      location: job.location,
      url: job.url,
      stage: eligible ? "shortlisted" : blockedEarly ? "blocked" : "filtered",
      reasons,
    });
    if (eligible) {
      const existing = byKey.get(groupKey(job));
      if (existing) {
        // Seen this job already: add the city instead of a new row.
        if (job.location && !existing.locations.includes(job.location)) existing.locations.push(job.location);
        existing.postings.push({ location: job.location, url: job.url });
        existing.remote ||= job.remote;
        const posted = job.postedAt?.toISOString() ?? null;
        if (posted && (!existing.postedAt || posted > existing.postedAt)) existing.postedAt = posted; // keep the newest date
        continue;
      }
      const match: Match = {
        id: `${job.source}:${job.externalId}`,
        company: job.company,
        title: job.title,
        location: job.location,
        locations: job.location ? [job.location] : [],
        postings: [{ location: job.location, url: job.url }],
        remote: job.remote,
        url: job.url,
        postedAt: job.postedAt ? job.postedAt.toISOString() : null,
        reasons: reasons.length ? reasons : ["passes all rules"],
        level: result.level,
        workType: result.workType,
        minYears: result.minYears,
        role: result.role,
      };
      byKey.set(groupKey(job), match);
      matches.push(match);
    }
  }

  return {
    funnel: { collected: jobs.length, passedLevelAndVisa, eligible: matches.length },
    companies,
    matches,
    errors,
    scored: false,
    updatedAt: new Date().toISOString(),
    allJobs,
    filters: { ...options, off: [...off].sort() },
    roleCounts: ROLE_CATEGORIES.map((name) => ({ name, count: roleCount.get(name) ?? 0 })),
    countryCounts: [...countryCount].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
  };
}
