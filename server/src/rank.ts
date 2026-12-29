// Scores each match against the resume and sorts best-first.
// The score combines two signals:
//   similarity (60%): how much the whole job text reads like your resume (AI embeddings)
//   skills     (40%): how many of the tools the job names are actually on your resume
// so a job that "sounds" like you but needs a stack you don't have can't come out on top.
import { cosine } from "./similarity.js";
import type { EmbedFn, Vector } from "./embeddings.js";
import type { Match } from "./matches.js";
import { fitLabels } from "./fit.js";
import { cachedSkills, reportFromList } from "./keywords.js";

const SIMILARITY_WEIGHT = 0.6;
const SKILLS_WEIGHT = 0.4;

// What ranking needs per job, prepared once per collection by the server (instead of building every
// job's text again on each request): the embedding key and the skills the job names.
export interface JobInputs {
  key(id: string): string;
  skills(id: string): string[];
}

export async function rankMatches(
  matches: Match[],
  jobTexts: Map<string, string> | JobInputs, // match id -> "title + description", or prepared inputs
  resume: string,
  embed: EmbedFn,
  // Optional: where job embeddings come from. Lets the server use only the ones already scored
  // (null = still being scored in the background) so a page never waits for OpenAI.
  // Gets the job texts, or with prepared JobInputs, the embedding keys.
  jobVectors?: (textsOrKeys: string[]) => Promise<(Vector | null)[]>,
): Promise<Match[]> {
  if (matches.length === 0) return matches;
  const prepared = jobTexts instanceof Map ? null : jobTexts;
  const texts = prepared ? null : matches.map((m) => (jobTexts as Map<string, string>).get(m.id) ?? m.title);
  const jobSkills = (i: number) => (prepared ? prepared.skills(matches[i].id) : cachedSkills(texts![i]));
  let resumeVec: Vector;
  let jobVecs: (Vector | null)[];
  if (prepared) {
    if (!jobVectors) throw new Error("rankMatches: prepared inputs need jobVectors");
    [resumeVec] = await embed([resume]);
    jobVecs = await jobVectors(matches.map((m) => prepared.key(m.id)));
  } else if (jobVectors) {
    [resumeVec] = await embed([resume]);
    jobVecs = await jobVectors(texts!);
  } else {
    [resumeVec, ...jobVecs] = await embed([resume, ...texts!]);
  }
  const similarity = jobVecs.map((v) => (v ? cosine(resumeVec, v) : null));

  // Similarity values bunch together (e.g. 0.42-0.55), so spread them over 0..1 within today's list.
  // (A loop, not Math.min(...array): spreading 6,000+ values into a call can overflow the stack.)
  let lo = Infinity, hi = -Infinity;
  for (const s of similarity) if (s !== null) { if (s < lo) lo = s; if (s > hi) hi = s; }
  // Not scored yet: assume the middle, so the job is judged on skills for now.
  const spread = (s: number | null) => (s === null ? 0.5 : hi > lo ? (s - lo) / (hi - lo) : 0.5);

  const have = new Set(cachedSkills(resume)); // read the resume once, not once per job
  const scored = matches.map((m, i) => {
    const report = reportFromList(have, jobSkills(i));
    const total = report.matched.length + report.missing.length;
    const coverage = total ? report.matched.length / total : 0.5; // job names no known skills: neutral
    const score = SIMILARITY_WEIGHT * spread(similarity[i]) + SKILLS_WEIGHT * coverage;
    return {
      ...m,
      score: Number(score.toFixed(3)),
      similarity: similarity[i] === null ? undefined : Number(similarity[i]!.toFixed(3)),
      skills: { matched: report.matched.length, total, missing: report.missing, found: report.matched },
    };
  });
  scored.sort((a, b) => b.score - a.score);

  const labels = fitLabels(scored.map((m) => m.score));
  // "Better than 92% of today's jobs": how many score lower (ties share the same number).
  const n = scored.length;
  const firstAt = new Map<number, number>();
  scored.forEach((m, i) => { if (!firstAt.has(m.score)) firstAt.set(m.score, i); });
  const percentile = (score: number) => (n > 1 ? Math.round((100 * (n - 1 - firstAt.get(score)!)) / (n - 1)) : 100);
  const ORDER = { strong: 0, good: 1, possible: 2 } as const;
  return scored
    .map((m, i) => {
      // Never call it "Strong" when the job names 4+ tools and you have fewer than half of them.
      const weakSkills = m.skills.total >= 4 && m.skills.matched / m.skills.total < 0.5;
      return { ...m, fit: labels[i] === "strong" && weakSkills ? ("good" as const) : labels[i], percentile: percentile(m.score) };
    })
    // A downgraded job moves below the Strong ones, so the list order agrees with the labels.
    .sort((a, b) => ORDER[a.fit] - ORDER[b.fit] || b.score - a.score);
}
