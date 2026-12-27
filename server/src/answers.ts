// Drafts answers to an application's open questions ("Why do you want to work here?") from YOUR resume.
// Same honesty rules as tailoring: nothing that isn't in the resume, and anything suspicious is flagged.
import type { ChatFn } from "./tailor.js";
import { findNewClaims } from "./tailor.js";

export interface DraftAnswer {
  question: string;
  answer: string;
  flags: string[]; // numbers/skills/companies that aren't in your resume: check them
}

const SYSTEM = `You write first drafts of answers to job application questions, in the candidate's own voice (first person).
Hard rules:
- Use ONLY facts from the RESUME. Never invent projects, employers, numbers, metrics, tools, awards or experiences.
- If the resume doesn't give enough to answer honestly, write exactly: [Write this one yourself: your resume doesn't cover it]
- For "why this company" questions, connect real things from the resume to what the JOB DESCRIPTION says the team does. Don't flatter or exaggerate.
- 60 to 140 words each. Plain, specific, varied sentence length. No buzzwords (passionate, leverage, thrilled, synergy, cutting-edge), no em dashes, no bullet points.
Return JSON only: {"answers": ["answer to question 1", "answer to question 2", ...]} in the same order as the questions.`;

export async function draftAnswers(
  questions: string[],
  resume: string,
  job: { company: string; title: string; description: string },
  chat: ChatFn,
): Promise<DraftAnswer[]> {
  const user = [
    `JOB: ${job.title || "Unknown role"} at ${job.company || "the company"}`,
    `JOB DESCRIPTION:\n${(job.description || "Not available").slice(0, 5000)}`,
    `RESUME:\n${resume}`,
    `QUESTIONS:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`,
  ].join("\n\n");
  const raw = (await chat(SYSTEM, user)).replace(/^```(json)?\s*|```\s*$/g, "").trim();
  let answers: unknown;
  try {
    answers = (JSON.parse(raw) as { answers?: unknown }).answers;
  } catch {
    throw new Error("The AI's answer wasn't in the expected format. Try again.");
  }
  if (!Array.isArray(answers)) throw new Error("The AI didn't return answers. Try again.");
  return questions.map((question, i) => {
    const answer = typeof answers[i] === "string" ? (answers[i] as string).replace(/\s*—\s*/g, ", ").trim() : "";
    return { question, answer, flags: answer.startsWith("[") ? [] : findNewClaims(resume, answer) };
  });
}
