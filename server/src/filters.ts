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

export function evaluate(job: Job): FilterResult {
  throw new Error("TODO: Step 3");
}
