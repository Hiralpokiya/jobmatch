// Reads the jobs on your resume into a list (title, company, dates) for application forms.
// Only copies what the resume says: a title or company that isn't in the resume text is dropped.
import type { ChatFn } from "./tailor.js";
import { cleanWorkHistory, type WorkEntry } from "./profile.js";

const SYSTEM = `Extract the candidate's work experience from this resume. Answer with JSON only:
{"jobs": [{"title": string, "company": string, "location": string|null, "start": "YYYY-MM", "end": "YYYY-MM"|null, "current": boolean}]}
Rules:
- Copy the job title and company name exactly as written in the resume. Do not invent or improve anything.
- Include jobs and internships (not education, not projects). Newest first.
- Dates: "Oct 2024" -> "2024-10". If only a year is given, use January ("2024-01"). "Present"/"Current" -> end null, current true.
- If the resume doesn't give a start date, use null for start.`;

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").replace(/\s+/g, " ").trim();

export async function workHistoryFromResume(chat: ChatFn, resume: string): Promise<WorkEntry[]> {
  const raw = await chat(SYSTEM, resume.slice(0, 8000));
  let jobs: unknown;
  try {
    jobs = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim())?.jobs;
  } catch {
    throw new Error("The AI's answer wasn't in the expected format. Try again.");
  }
  const text = squash(resume);
  const inResume = (s: unknown) => typeof s === "string" && squash(s).length >= 2 && text.includes(squash(s));
  const found = Array.isArray(jobs) ? jobs.filter((j) => inResume(j?.title) && inResume(j?.company)) : [];
  return cleanWorkHistory(found.map((j) => ({ ...j, start: j.start ?? "", end: j.end ?? "" })));
}
