// Interview prep: from the job description and your resume, what to expect and what to say.
// Honesty rule (like tailoring): anything presented as YOUR experience must be a quote from your resume.
// The server checks every quote; one that isn't really in the resume is dropped and shown as a gap.
import type pg from "pg";
import type { ChatFn } from "./tailor.js";

export interface Prep {
  role: string;                                                     // one line: what the job is about
  requirements: { skill: string; evidence: string | null; strength: "strong" | "some" | "gap" }[];
  technical: { question: string; tip: string }[];
  behavioral: { question: string; story: string | null }[];         // story = a quote from your resume to build the answer on
  review: { topic: string; why: string }[];                         // gaps worth brushing up before the interview
  ask: string[];                                                    // good questions to ask them
  hadDescription: boolean;                                          // false: made from the title only
  createdAt: string;
}

const SYSTEM = `You help a job seeker prepare for an interview. Answer with JSON only, no prose, in this shape:
{"role": string, "requirements": [{"skill": string, "evidence": string|null, "strength": "strong"|"some"|"gap"}],
 "technical": [{"question": string, "tip": string}], "behavioral": [{"question": string, "story": string|null}],
 "review": [{"topic": string, "why": string}], "ask": [string]}
Rules:
- "role": one sentence on what this job mostly does, from the job description.
- "requirements": the 5-8 most important requirements in the job description. "evidence" MUST be copied word for word
  from the RESUME (a short phrase, at most 20 words) that shows the candidate has it, or null if the resume doesn't show it.
  strength: "strong" = clearly shown, "some" = related experience, "gap" = not in the resume.
- Never invent experience, employers, numbers or skills. If the resume doesn't show it, it's a gap.
- "technical": 5-7 questions this interview is likely to ask, based on the job's stack and level. "tip": how to answer,
  pointing to a specific resume project or role when one fits (name it as it appears in the resume), else what to study.
- "behavioral": 3-4 likely questions. "story": a word-for-word phrase from the RESUME to build the answer on, or null.
- "review": 2-5 gaps or weak areas worth reviewing before the interview, with why.
- "ask": 3 thoughtful questions the candidate can ask the interviewer about this specific role/team.
Keep every string short and concrete.`;

export function prepPrompt(job: { title: string; company: string; description: string }, resume: string): string {
  return `JOB: ${job.title} at ${job.company}\n\nJOB DESCRIPTION:\n${job.description.slice(0, 7000) || "(not available: use the title)"}\n\nRESUME:\n${resume.slice(0, 7000)}`;
}

// Same text after ignoring case, punctuation and spacing (resumes come from PDFs: line breaks, bullets).
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#.%]+/g, " ").replace(/\s+/g, " ").trim();
export function inResume(quote: string | null | undefined, resume: string): boolean {
  if (!quote) return false;
  const q = squash(quote);
  return q.length >= 3 && squash(resume).includes(q);
}

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const arr = (v: unknown, max: number) => (Array.isArray(v) ? v.slice(0, max) : []);

// Parses the AI's answer and enforces the honesty rule.
export function parsePrep(raw: string, resume: string, hadDescription: boolean): Prep {
  const json = raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(json);
  } catch {
    throw new Error("The AI's answer wasn't in the expected format. Try again.");
  }
  const requirements = arr(d.requirements, 8).map((r: any) => {
    const evidence = inResume(r?.evidence, resume) ? str(r.evidence, 200) : null;
    const said = r?.strength === "strong" || r?.strength === "some" ? r.strength : "gap";
    return { skill: str(r?.skill, 120), evidence, strength: evidence ? said : ("gap" as const) };
  }).filter((r) => r.skill);
  return {
    role: str(d.role, 300),
    requirements,
    technical: arr(d.technical, 7).map((t: any) => ({ question: str(t?.question), tip: str(t?.tip, 400) })).filter((t) => t.question),
    behavioral: arr(d.behavioral, 4).map((b: any) => ({ question: str(b?.question), story: inResume(b?.story, resume) ? str(b.story, 200) : null })).filter((b) => b.question),
    review: arr(d.review, 5).map((r: any) => ({ topic: str(r?.topic, 120), why: str(r?.why, 300) })).filter((r) => r.topic),
    ask: arr(d.ask, 3).map((q) => str(q)).filter(Boolean),
    hadDescription,
    createdAt: new Date().toISOString(),
  };
}

export async function makePrep(chat: ChatFn, job: { title: string; company: string; description: string }, resume: string): Promise<Prep> {
  const raw = await chat(SYSTEM, prepPrompt(job, resume));
  return parsePrep(raw, resume, job.description.trim().length > 200);
}

export interface PrepStore {
  get(applicationId: number): Promise<Prep | null>;
  save(applicationId: number, prep: Prep): Promise<void>;
}
export function pgPrepStore(pool: pg.Pool, userId: number): PrepStore {
  return {
    async get(applicationId) {
      const { rows } = await pool.query("SELECT data FROM interview_preps WHERE user_id = $1 AND application_id = $2", [userId, applicationId]);
      return rows[0]?.data ?? null;
    },
    async save(applicationId, prep) {
      await pool.query(
        `INSERT INTO interview_preps (application_id, user_id, data) VALUES ($1, $2, $3)
         ON CONFLICT (application_id) DO UPDATE SET data = EXCLUDED.data, created_at = now()`,
        [applicationId, userId, JSON.stringify(prep)],
      );
    },
  };
}
