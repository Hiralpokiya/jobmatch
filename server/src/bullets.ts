// Stronger bullets: AI suggestions for individual resume bullets, aimed at one job.
// Each suggestion may only reword what the bullet already says. A suggestion that adds a number,
// a skill or a company name that isn't already there is thrown away before you see it.
import type { ChatFn } from "./tailor.js";
import { extractSkills } from "./keywords.js";
import { resumeBlocks } from "./resumeBlocks.js";

export interface BulletSuggestion {
  original: string; // the bullet exactly as on your resume (without "• ")
  improved: string; // may contain **bold** around numbers already in the bullet
  why: string;
}

const SYSTEM = `You improve resume bullets for one specific job. Answer with JSON only:
{"suggestions": [{"original": string, "improved": string, "why": string}]}
Rules:
- Pick up to 8 bullets that would gain the most for THIS job. Copy "original" exactly as written.
- Keep every fact. Never add numbers, percentages, tools, technologies, team sizes, users, companies or results that the bullet doesn't already state.
- You MAY: start with a strong past-tense action verb (Built, Designed, Reduced, Automated, Led...), use the job's wording when it means the same thing,
  put the impact first, cut filler words, and wrap numbers that are ALREADY in the bullet in **double asterisks** (e.g. **40%**).
- Keep each improved bullet to one or two lines (under 220 characters). Plain text otherwise, no "•".
- "why": a few words, e.g. "stronger verb, job's wording (data pipelines)".
- If a bullet is already strong, leave it out.`;

const norm = (s: string) => s.toLowerCase().replace(/\*\*/g, "").replace(/[^a-z0-9%+#.]+/g, " ").trim();
const numbersIn = (s: string) => (s.replace(/\*\*/g, "").match(/\d[\d,.]*\s*(%|x|\+|k|m)?/gi) ?? []).map((n) => n.replace(/[\s,]/g, "").replace(/\.$/, "").toLowerCase());

// Why a suggestion can't be shown, or null if it only rewords facts already there.
export function addsFacts(original: string, improved: string, resume: string): string | null {
  const have = new Set(numbersIn(original));
  const newNumber = numbersIn(improved).find((n) => !have.has(n));
  if (newNumber) return `adds the number ${newNumber}`;
  const skills = new Set(extractSkills(resume));
  const newSkill = extractSkills(improved.replace(/\*\*/g, "")).find((s) => !skills.has(s));
  if (newSkill) return `adds ${newSkill}`;
  const r = resume.toLowerCase();
  const name = (improved.match(/\b[A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)*\s+(?:Inc|LLC|LLP|Ltd|Corp)\b/g) ?? []).find((n) => !r.includes(n.toLowerCase()));
  if (name) return `adds ${name}`;
  // Bold only around numbers that are already there
  const bolded = [...improved.matchAll(/\*\*(.+?)\*\*/g)].map((m) => m[1]);
  if (bolded.some((b) => !/\d/.test(b) || b.length > 30)) return "bolds something that isn't a number";
  return null;
}

export async function suggestBullets(
  chat: ChatFn,
  resume: string,
  job: { title: string; description: string },
): Promise<{ suggestions: BulletSuggestion[]; dropped: number }> {
  const bullets = resumeBlocks(resume).flatMap((b) => (b.kind === "bullets" ? b.items : []));
  if (!bullets.length) return { suggestions: [], dropped: 0 };
  const raw = await chat(SYSTEM, `JOB: ${job.title}\n\nJOB DESCRIPTION:\n${job.description.slice(0, 5000)}\n\nRESUME BULLETS:\n${bullets.map((b) => `- ${b}`).join("\n")}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim())?.suggestions;
  } catch {
    throw new Error("The AI's answer wasn't in the expected format. Try again.");
  }
  const byNorm = new Map(bullets.map((b) => [norm(b), b]));
  const out: BulletSuggestion[] = [];
  let dropped = 0;
  for (const s of Array.isArray(parsed) ? parsed.slice(0, 8) : []) {
    const original = byNorm.get(norm(String(s?.original ?? "")));
    const improved = String(s?.improved ?? "").replace(/^[•\-*]\s*/, "").trim().slice(0, 300);
    if (!original || !improved || norm(improved) === norm(original) && !improved.includes("**")) continue;
    if (out.some((o) => o.original === original)) continue;
    if (addsFacts(original, improved, resume)) { dropped++; continue; }
    out.push({ original, improved, why: String(s?.why ?? "").slice(0, 120) });
  }
  return { suggestions: out, dropped };
}

// Puts the accepted suggestions into the resume text (each original bullet line replaced).
export function applySuggestions(text: string, accepted: { original: string; improved: string }[]): string {
  const lines = text.split("\n");
  for (const a of accepted) {
    const i = lines.findIndex((l) => norm(l.replace(/^\s*[•●▪◦\-*–]\s*/, "")) === norm(a.original));
    if (i >= 0) lines[i] = `${lines[i].match(/^\s*[•●▪◦\-*–]\s*/)?.[0] ?? "• "}${a.improved}`;
  }
  return lines.join("\n");
}
