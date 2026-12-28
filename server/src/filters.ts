// Explainable eligibility filters. Every rejection says WHY and which RULE caused it,
// so the dashboard can switch rules off and show what that changes.
import type { Job } from "./models.js";
import { NOT_LISTED, US, detectCountries } from "./countries.js";
import { DEFAULT_ROLES, roleOf, type RoleCategory } from "./roles.js";

// The rules you can see as pills on the dashboard.
//   sponsorship is always on: the server refuses to switch it off.
//   level is not on/off: you pick which experience levels you want (see LEVELS).
export const RULES = ["level", "location", "worktype", "posted", "clearance", "role", "sponsorship"] as const;
export type Rule = (typeof RULES)[number];

// Rules that make up the funnel's "Passed level and visa rules" step.
export const LEVEL_AND_VISA_RULES: Rule[] = ["level", "clearance", "sponsorship"];

// Experience levels, lowest to highest. Each job gets exactly one.
export const LEVELS = ["internship", "entry", "mid", "experienced"] as const;
export type Level = (typeof LEVELS)[number];
export const DEFAULT_LEVELS: Level[] = ["entry"];

export const WORK_TYPES = ["remote", "hybrid", "onsite"] as const;
export type WorkType = (typeof WORK_TYPES)[number];

// What you picked in the dropdowns. Anything you leave out uses the default.
export interface Criteria {
  levels: Level[];
  countries: string[];              // e.g. ["United States", "Not listed"]
  workTypes: WorkType[];
  postedWithinHours: number | null; // null = all time
  roles: RoleCategory[];
  roleMode: "show" | "hide";        // show only these roles, or hide these roles
  now: number;                      // "current time" (tests pass a fixed one)
}
export const DEFAULT_COUNTRIES = [US, NOT_LISTED];
export const DEFAULT_CRITERIA: Omit<Criteria, "now"> = {
  levels: DEFAULT_LEVELS,
  countries: DEFAULT_COUNTRIES,
  workTypes: [...WORK_TYPES],
  postedWithinHours: null,
  roles: DEFAULT_ROLES,
  roleMode: "show",
};

export interface FilterResult {
  eligible: boolean;       // passes every rule (with the given max years)
  reasons: string[];       // why it was kept or rejected, shown in the UI
  minYears: number | null;
  level: Level;
  countries: string[];   // where the job is; ["Not listed"] if the posting doesn't say
  workType: WorkType;
  role: RoleCategory;
  failed: { rule: Rule; reason: string }[]; // every rule it broke, with the message
}

const YEARS = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?\+?\s*years?/gi;

export function minYearsRequired(text: string): number | null {
  const values = [...text.matchAll(YEARS)]   // every match in the text
    .map((m) => Number(m[1]))                // take the first number of each
    .filter((v) => v <= 15);                 // ignore "founded 25 years ago"
  return values.length ? Math.min(...values) : null;
}


// Patterns on the TITLE
const SENIOR = /\b(senior|sr\.?|staff|principal|lead|manager|director|head of|architect|vp|chief|iii|iv)\b/i;
const LEVEL_TWO = /\b(ii|2)\s*$|\bii\b/i; // "Software Engineer II" = mid level
const INTERN = /\b(intern|internship|co-?op)\b/i;
const EARLY = /\b(new grad|new college grad|early career|university grad|graduate|junior|jr\.?|associate|entry[- ]level|engineer i|developer i)\b/i;


// Patterns on the DESCRIPTION
const CLEARANCE = /(security clearance|secret clearance|ts\/sci|top secret|active clearance|clearance required)/i;
const CITIZENSHIP = /(u\.?s\.? citizen|\bitar\b|u\.?s\.? person)/i;
const NO_SPONSORSHIP = /(will not|cannot|can not|unable to|do not|does not|not able to)\s+(provide\s+|offer\s+)?sponsor|without (visa )?sponsorship|no (visa )?sponsorship|sponsorship is not available/i;

// Decides the job's level from its title and the years it asks for. The highest signal wins:
// "Senior" title or 5+ years -> experienced; "II" or 3-4 years -> mid; "Intern" -> internship; else entry.
export function jobLevel(title: string, minYears: number | null): { level: Level; why: string[] } {
  const why: string[] = [];
  let level: Level = "entry";
  const raise = (to: Level, reason: string) => {
    why.push(reason);
    if (LEVELS.indexOf(to) > LEVELS.indexOf(level)) level = to;
  };
  if (INTERN.test(title)) {
    why.push("internship");
    level = "internship";
  }
  const senior = title.match(SENIOR);
  if (senior) raise("experienced", `senior title ('${senior[0]}')`);
  else if (LEVEL_TWO.test(title)) raise("mid", "level II title");
  if (minYears !== null && minYears >= 5) raise("experienced", `asks for ${minYears}+ years`);
  else if (minYears !== null && minYears >= 3) raise("mid", `asks for ${minYears}+ years`);
  return { level, why };
}

// Remote if the board says so; hybrid if the title/location (or failing that, the description) says hybrid.
export function workTypeOf(job: Job): WorkType {
  if (/\bhybrid\b/i.test(`${job.title} ${job.location}`)) return "hybrid";
  if (job.remote) return "remote";
  if (/\bhybrid\b/i.test(job.description)) return "hybrid";
  return "onsite";
}

// Everything about a job that doesn't depend on your filters, worked out once per job and remembered
// (WeakMap: forgotten automatically when the job object is gone). Reading 6,000+ descriptions with
// regexes on every filter change was the slowest part of the page on a small server.
interface JobFacts {
  minYears: number | null;
  level: Level;
  why: string[];
  clearance: boolean;
  citizenship: boolean;
  noSponsorship: boolean;
  role: RoleCategory;
  countries: string[];
  workType: WorkType;
  early: boolean;
}
const factsCache = new WeakMap<Job, JobFacts>();

function jobFacts(job: Job): JobFacts {
  let f = factsCache.get(job);
  if (!f) {
    const minYears = minYearsRequired(job.description);
    const { level, why } = jobLevel(job.title, minYears);
    const found = detectCountries(`${job.title} ${job.location}`);
    f = {
      minYears, level, why,
      clearance: CLEARANCE.test(job.description),
      citizenship: CITIZENSHIP.test(job.description),
      noSponsorship: NO_SPONSORSHIP.test(job.description),
      role: roleOf(job.title),
      countries: found.length ? found : [NOT_LISTED],
      workType: workTypeOf(job),
      early: EARLY.test(job.title),
    };
    factsCache.set(job, f);
  }
  return f;
}

// Works out the facts for many jobs ahead of time, a few hundred at a time, so the server keeps
// answering other requests meanwhile (used right after jobs are loaded or collected).
export async function prepareFacts(jobs: Job[], extra?: (job: Job) => void): Promise<void> {
  for (let i = 0; i < jobs.length; i++) {
    jobFacts(jobs[i]);
    extra?.(jobs[i]);
    if (i % 250 === 249) await new Promise((r) => setImmediate(r));
  }
}

export function evaluate(job: Job, criteria: Partial<Criteria> = {}): FilterResult {
  const { levels, countries: wanted, workTypes, postedWithinHours, roles, roleMode } = { ...DEFAULT_CRITERIA, ...criteria };
  const now = criteria.now ?? Date.now();
  const reasons: string[] = [];
  const failed: FilterResult["failed"] = [];
  let eligible = true;
  const reject = (rule: Rule, reason: string) => {
    eligible = false;
    reasons.push(reason);
    failed.push({ rule, reason });
  };

  const { minYears, level, why, clearance, citizenship, noSponsorship, role, countries, workType, early } = jobFacts(job);
  if (!levels.includes(level)) {
    if (why.length === 0) reject("level", "entry level"); // you unticked Entry Level
    for (const w of why) reject("level", w);
  }

  if (clearance) reject("clearance", "requires security clearance");
  if (citizenship) reject("clearance", "requires US citizenship");
  if (noSponsorship) reject("sponsorship", "states no visa sponsorship");
  const listed = roles.includes(role);
  if (roleMode === "show" ? !listed : listed) {
    const defaultRoles = roleMode === "show" && roles.length === DEFAULT_ROLES.length && DEFAULT_ROLES.every((r) => roles.includes(r));
    if (defaultRoles) reject("role", role === "Hardware & Electrical" ? "hardware/low-level role" : "not a software/data role");
    else reject("role", roleMode === "show" ? `${role} role` : `${role} role (hidden)`);
  }

  if (!countries.some((c) => wanted.includes(c))) {
    const onlyUs = wanted.every((c) => c === US || c === NOT_LISTED);
    reject("location", onlyUs ? "outside the US" : `in ${countries.join(", ")}`);
  }

  if (!workTypes.includes(workType)) reject("worktype", workType === "onsite" ? "on-site" : workType);

  if (postedWithinHours !== null) {
    const posted = job.postedAt?.getTime();
    if (posted === undefined) reject("posted", "posting date unknown");
    else if (now - posted > postedWithinHours * 3_600_000) {
      reject("posted", `posted ${Math.floor((now - posted) / 86_400_000)} days ago`);
    }
  }

  if (eligible) {
    if (level !== "entry") reasons.push(level === "mid" ? "mid level" : level === "experienced" ? "experienced level" : "internship");
    if (early) reasons.push("early-career title");
    if (workType !== "onsite") reasons.push(workType);
  }
  return { eligible, reasons, minYears, level, countries, workType, role, failed };
}
