// Interview practice: questions for a job, a role or a set of skills, and feedback on your answers.
// Feedback may point to your resume, never invent experience for you.
import type { ChatFn } from "./tailor.js";

export interface PracticeTarget {
  title: string;          // job title or role, e.g. "Junior Data Engineer"
  company?: string;
  description?: string;   // the job description, when there is one
  skills?: string[];      // skill practice: what to ask about
}
export type QuestionKind = "technical" | "behavioral" | "mixed";
export type Difficulty = "easy" | "medium" | "hard";

export interface Question {
  question: string;
  type: "technical" | "behavioral";
  skill: string | null;    // what it tests, e.g. "SQL joins"
  difficulty: Difficulty;
}

export interface Feedback {
  score: number;           // 1-5
  verdict: string;         // one line
  strengths: string[];
  improve: string[];
  betterAnswer: string;    // an outline of a stronger answer (your resume's facts only)
  followUp: string | null; // what an interviewer might ask next
}

const str = (v: unknown, max = 400) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const list = (v: unknown, n: number, max = 300) => (Array.isArray(v) ? v.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
function parseJson(raw: string): any {
  try {
    return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
  } catch {
    throw new Error("The AI's answer wasn't in the expected format. Try again.");
  }
}

const QUESTIONS_SYSTEM = `You are an interviewer preparing questions for a mock interview. Answer with JSON only:
{"questions": [{"question": string, "type": "technical"|"behavioral", "skill": string|null, "difficulty": "easy"|"medium"|"hard"}]}
Rules:
- Questions a real interviewer for this job/role/skills would ask. Specific, not generic trivia.
- Mix difficulty sensibly for the candidate's level unless a difficulty is requested.
- "skill": the main skill or topic the question tests (2-4 words), or null for behavioral.
- For behavioral questions, prefer ones that let the candidate use projects or roles from their resume.
- No duplicates. Short, clear questions.`;

export async function makeQuestions(
  chat: ChatFn,
  target: PracticeTarget,
  resume: string,
  opts: { kind: QuestionKind; count: number; difficulty?: Difficulty },
): Promise<Question[]> {
  const ask = target.skills?.length
    ? `Skill practice. Ask only about these skills: ${target.skills.join(", ")}. Technical questions only.`
    : `Mock interview for: ${target.title}${target.company ? ` at ${target.company}` : ""}. Question types: ${opts.kind === "mixed" ? "about half technical, half behavioral" : `${opts.kind} only`}.`;
  const user = `${ask}
Number of questions: ${opts.count}.${opts.difficulty ? ` Difficulty: ${opts.difficulty}.` : ""}
${target.description ? `\nJOB DESCRIPTION:\n${target.description.slice(0, 6000)}\n` : ""}
CANDIDATE'S RESUME (for level and to make behavioral questions relevant):
${resume.slice(0, 5000)}`;
  const d = parseJson(await chat(QUESTIONS_SYSTEM, user));
  const items: unknown[] = Array.isArray(d?.questions) ? d.questions : [];
  const out = items.map((q: any) => ({
    question: str(q?.question, 400),
    type: q?.type === "behavioral" ? "behavioral" as const : "technical" as const,
    skill: str(q?.skill, 60) || null,
    difficulty: q?.difficulty === "easy" || q?.difficulty === "hard" ? q.difficulty : "medium" as Difficulty,
  })).filter((q) => q.question);
  if (!out.length) throw new Error("The AI didn't return any questions. Try again.");
  return out.slice(0, opts.count);
}

const GRADE_SYSTEM = `You are a fair, encouraging but honest interviewer giving feedback on one answer in a mock interview.
Answer with JSON only:
{"score": 1-5, "verdict": string, "strengths": [string], "improve": [string], "betterAnswer": string, "followUp": string|null}
Scoring: 5 = would impress a hiring manager; 4 = solid; 3 = acceptable with gaps; 2 = weak; 1 = off-topic or empty.
Rules:
- Judge correctness, depth, structure (for behavioral: situation, task, action, result), and clarity.
- "strengths" and "improve": 1-3 short, specific points each. If the answer is wrong, say what is wrong.
- "betterAnswer": a short outline (3-6 lines) of a stronger answer. When you mention the candidate's experience, use ONLY
  projects, roles or facts that appear in their RESUME; never invent numbers, employers or results. If nothing in the
  resume fits, give a general structure instead.
- "followUp": one question an interviewer would likely ask next, or null.`;

export async function gradeAnswer(
  chat: ChatFn,
  input: { question: string; answer: string; context: PracticeTarget },
  resume: string,
): Promise<Feedback> {
  const user = `CONTEXT: ${input.context.skills?.length ? `skill practice (${input.context.skills.join(", ")})` : `${input.context.title}${input.context.company ? ` at ${input.context.company}` : ""}`}
${input.context.description ? `JOB DESCRIPTION (excerpt):\n${input.context.description.slice(0, 2500)}\n` : ""}
QUESTION: ${input.question}

CANDIDATE'S ANSWER:
${input.answer.slice(0, 4000)}

CANDIDATE'S RESUME:
${resume.slice(0, 5000)}`;
  const d = parseJson(await chat(GRADE_SYSTEM, user));
  const score = Math.min(5, Math.max(1, Math.round(Number(d?.score) || 1)));
  return {
    score,
    verdict: str(d?.verdict, 200),
    strengths: list(d?.strengths, 3),
    improve: list(d?.improve, 3),
    betterAnswer: str(d?.betterAnswer, 1200),
    followUp: str(d?.followUp, 300) || null,
  };
}
