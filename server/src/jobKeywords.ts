// Every keyword a job description asks for, and which of them your resume already shows.
//   1. the known tools list (keywords.ts: React, AWS, Kafka... with their spellings and aliases)
//   2. plus, when OpenAI is set up, the AI lists the other skills, methods and domain terms in the
//      description ("microservices", "data modeling", "A/B testing"...). Cached per description.
// Each keyword is then looked for in the resume (ignoring case, punctuation and simple plurals).
import { createHash } from "node:crypto";
import { keywordReport, type KeywordReport } from "./keywords.js";
import type { ChatFn } from "./tailor.js";

const SYSTEM = `List the keywords an applicant tracking system would look for in this job description:
hard skills, programming languages, frameworks, tools, platforms, databases, methodologies (e.g. "Agile", "CI/CD",
"microservices"), technical concepts (e.g. "data modeling", "REST APIs", "unit testing"), certifications and domain
terms. Not soft skills, not degrees, not years, not benefits, not company names.
Each keyword 1-4 words, as written in the description. At most 30, most important first.
Answer with a JSON array of strings only.`;

const cache = new Map<string, string[]>();
const MAX_CACHE = 300;

export async function aiKeywords(chat: ChatFn, description: string): Promise<string[]> {
  const key = createHash("sha256").update(description).digest("hex");
  const hit = cache.get(key);
  if (hit) return hit;
  const raw = await chat(SYSTEM, description.slice(0, 7000));
  let list: unknown;
  try {
    list = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, "").trim());
  } catch {
    return [];
  }
  const words = (Array.isArray(list) ? list : [])
    .filter((w): w is string => typeof w === "string")
    .map((w) => w.trim().replace(/\s+/g, " "))
    .filter((w) => w.length >= 2 && w.length <= 40 && w.split(" ").length <= 4)
    .slice(0, 30);
  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value!);
  cache.set(key, words);
  return words;
}

// "CI/CD pipelines" -> "ci cd pipelines"; keeps + # . so C++, C#, Node.js stay distinct.
const squash = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\s+/g, " ").trim()} `;
const singular = (w: string) => w.replace(/(ies)$/, "y").replace(/([^s])s$/, "$1");

// Is this keyword on the resume? Whole words; "microservices" also matches "microservice".
export function onResume(keyword: string, resume: string): boolean {
  const k = squash(keyword).trim();
  if (!k) return false;
  const text = squash(resume);
  if (text.includes(` ${k} `)) return true;
  const one = k.split(" ").map(singular).join(" ");
  const textOne = ` ${text.trim().split(" ").map(singular).join(" ")} `;
  return textOne.includes(` ${one} `);
}

const GENERIC = new Set(["pipeline", "pipelines", "development", "framework", "frameworks", "service", "services", "api", "apis", "platform", "platforms", "tool", "tools", "experience", "skills", "stack", "technologies", "environment", "environments"]);

export interface JobKeywords extends KeywordReport {
  ai: boolean; // whether the AI list was used (false: known tools only)
}

export async function jobKeywords(resume: string, job: { title: string; description: string }, chat: ChatFn | null): Promise<JobKeywords> {
  const base = keywordReport(resume, `${job.title}\n${job.description}`);
  let extra: string[] = [];
  if (chat && job.description.trim().length > 100) {
    try {
      extra = await aiKeywords(chat, job.description);
    } catch {
      extra = []; // AI down: the known-tools list still works
    }
  }
  // Skip AI keywords the known list already covers: the same word ("react" vs "React"), or the same tool
  // plus a generic word ("CI/CD pipelines" when "CI/CD" is there).
  const known = new Set([...base.matched, ...base.missing].map((s) => squash(s).trim()));
  const covered = (key: string) => known.has(key) || [...known].some((x) => {
    if (!key.startsWith(`${x} `) && !key.endsWith(` ${x}`)) return false;
    const rest = key.replace(x, "").trim().split(" ");
    return rest.every((w) => GENERIC.has(w));
  });
  const seen = new Set<string>();
  const matched = [...base.matched];
  const missing: string[] = [];
  // The known list's own check misses plurals ("microservice" on the resume for "Microservices").
  for (const k of base.missing) (onResume(k, resume) ? matched : missing).push(k);
  for (const k of extra) {
    const key = squash(k).trim();
    if (!key || covered(key) || seen.has(key)) continue;
    seen.add(key);
    (onResume(k, resume) ? matched : missing).push(k);
  }
  const total = matched.length + missing.length;
  return { matched, missing, coverage: total ? Number((matched.length / total).toFixed(2)) : 0, ai: extra.length > 0 };
}
