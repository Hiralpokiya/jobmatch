// Explainable eligibility filters. YOUR NEXT EXERCISE: build this step by step (see chat).
import type { Job } from "./models.js";

export interface FilterResult {
  eligible: boolean;
  reasons: string[];       // why it was kept or rejected, shown in the UI
  minYears: number | null;
}

const YEARS = /(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?\+?\s*years?/gi;

export function minYearsRequired(text: string): number | null {
  const values = [...text.matchAll(YEARS)]   // every match in the text
    .map((m) => Number(m[1]))                // take the first number of each
    .filter((v) => v <= 15);                 // ignore "founded 25 years ago"
  return values.length ? Math.min(...values) : null;
}

const MAX_YEARS = 2;

// Patterns on the TITLE
const SENIOR = /\b(senior|sr\.?|staff|principal|lead|manager|director|head of|architect|vp|chief|ii|iii|iv)\b/i;
const INTERN = /\b(intern|internship|co-?op)\b/i;
const EARLY = /\b(new grad|new college grad|early career|university grad|graduate|junior|jr\.?|associate|entry[- ]level|engineer i|developer i)\b/i;

const SOFTWARE_ROLE = /\b(software|developer|full[- ]?stack|front[- ]?end|back[- ]?end|web|data engineer|analytics engineer|data analyst|qa|quality engineer|sdet|support engineer|platform|devops|site reliability)\b/i;
const HARDWARE_ROLE = /\b(firmware|signal integrity|hardware|asic|fpga|kernel|embedded)\b/i;
const NON_US = /\b(france|paris|lille|germany|nrw|uk|london|sweden|norway|denmark|prague|japan|tokyo|singapore|taiwan|turkey|queensland|new zealand|toronto|canada|emea|lithuania|india)\b/i;

// Patterns on the DESCRIPTION
const CLEARANCE = /(security clearance|secret clearance|ts\/sci|top secret|active clearance|clearance required)/i;
const CITIZENSHIP = /(u\.?s\.? citizen|\bitar\b|u\.?s\.? person)/i;
const NO_SPONSORSHIP = /(will not|cannot|can not|unable to|do not|does not|not able to)\s+(provide\s+|offer\s+)?sponsor|without (visa )?sponsorship|no (visa )?sponsorship|sponsorship is not available/i;

export function evaluate(job: Job): FilterResult {
  const reasons: string[] = [];
  let eligible = true;
  const reject = (reason: string) => {
    eligible = false;
    reasons.push(reason);
  };

  const senior = job.title.match(SENIOR);
  if (senior) reject(`senior title ('${senior[0]}')`);
  if (INTERN.test(job.title)) reject("internship");
  if (CLEARANCE.test(job.description)) reject("requires security clearance");
  if (CITIZENSHIP.test(job.description)) reject("requires US citizenship");
  if (NO_SPONSORSHIP.test(job.description)) reject("states no visa sponsorship");
  if (!SOFTWARE_ROLE.test(job.title)) reject("not a software/data role");
  if (HARDWARE_ROLE.test(job.title)) reject("hardware/low-level role");
  if (NON_US.test(`${job.title} ${job.location}`)) reject("outside the US");

  const minYears = minYearsRequired(job.description);
  if (minYears !== null && minYears > MAX_YEARS) reject(`asks for ${minYears}+ years`);

  if (eligible) {
    if (EARLY.test(job.title)) reasons.push("early-career title");
    if (job.remote) reasons.push("remote");
  }
  return { eligible, reasons, minYears };
}
