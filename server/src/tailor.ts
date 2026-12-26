// Honest resume tailoring: the AI may only reorder, select and reword what's ALREADY in your resume.
// After it answers, we check its text against the original and flag anything that looks new
// (a number, a skill, or a company that isn't in your resume). You review before using it.
import { extractSkills, keywordReport, type KeywordReport } from "./keywords.js";

export type ChatFn = (system: string, user: string) => Promise<string>;

export interface TailorResult {
  text: string;
  flags: string[];          // things to double-check: possibly not in your real resume
  report: KeywordReport;    // before tailoring
  reportAfter: KeywordReport;
}

const SYSTEM = `You tailor resumes for a specific job. Hard rules:
- Use ONLY facts from the ORIGINAL RESUME. Never invent employers, titles, dates, degrees, numbers, metrics, tools or skills.
- Do not add a skill the resume doesn't list, even if the job asks for it.
- You MAY: reorder the skills so the job's skills come first; rewrite the summary (2-3 lines) to fit the job using only resume facts;
  reorder bullets within a role so the most relevant come first; reword bullets to use the job's wording when the meaning is the same;
  drop the least relevant bullets or projects to keep it to one page.
- Keep the same section headings in CAPITALS, the same name and contact line, and every job title, company and date exactly as written.
- Bullets start with "• ". Plain text only, no markdown.
Return only the resume text.`;

export async function tailorResume(resume: string, job: { title: string; company: string; description: string }, chat: ChatFn): Promise<TailorResult> {
  const user = `JOB: ${job.title} at ${job.company}\n\nJOB DESCRIPTION:\n${job.description.slice(0, 6000)}\n\nORIGINAL RESUME:\n${resume}`;
  const text = (await chat(SYSTEM, user)).replace(/^```\w*\n?|```$/g, "").trim();
  return {
    text,
    flags: findNewClaims(resume, text),
    report: keywordReport(resume, job.description),
    reportAfter: keywordReport(text, job.description),
  };
}

// Anything in the tailored text that the original resume doesn't support.
export function findNewClaims(original: string, tailored: string): string[] {
  const flags: string[] = [];
  const norm = (s: string) => s.toLowerCase().replace(/,/g, "");
  const orig = norm(original);

  // 1. Numbers and metrics: "40%", "3x", "10,000", "2025"
  const numbers = tailored.match(/\b\d[\d,.]*\s*(%|x|\+|k|m)?/gi) ?? [];
  for (const n of new Set(numbers.map((x) => x.trim()))) {
    if (!orig.includes(norm(n).replace(/\s+/g, ""))  && !orig.includes(norm(n))) flags.push(`Number "${n}" isn't in your resume`);
  }

  // 2. Skills
  const had = new Set(extractSkills(original));
  for (const skill of extractSkills(tailored)) {
    if (!had.has(skill)) flags.push(`Skill "${skill}" isn't in your resume`);
  }

  // 3. Capitalised names (companies, products) that never appear in the original
  //    Words are joined by spaces only (not line breaks), so a heading on the line above isn't glued on.
  const names = tailored.match(/\b[A-Z][a-zA-Z]+(?:[ \t]+[A-Z][a-zA-Z]+)*[ \t]+(?:Inc|LLC|LLP|Ltd|Corp)\b\.?/g) ?? [];
  for (const name of new Set(names)) if (!orig.includes(norm(name))) flags.push(`"${name}" isn't in your resume`);

  return flags;
}

// Real ChatFn: OpenAI's chat completions API. The model can be changed in .env with OPENAI_CHAT_MODEL.
export function openAIChat(apiKey: string, fetchFn: typeof fetch = fetch): ChatFn {
  const model = process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini";
  return async (system, user) => {
    const res = await fetchFn("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model, temperature: 0.2, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`OpenAI ${res.status}: ${body?.error?.message ?? "request failed"}`);
    const text = body?.choices?.[0]?.message?.content;
    if (typeof text !== "string" || !text.trim()) throw new Error("OpenAI returned an empty answer");
    return text;
  };
}
