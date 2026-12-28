// Scores each match against the resume and sorts best-first.
// The score combines two signals:
//   similarity (60%): how much the whole job text reads like your resume (AI embeddings)
//   skills     (40%): how many of the tools the job names are actually on your resume
// so a job that "sounds" like you but needs a stack you don't have can't come out on top.
import { cosine } from "./similarity.js";
import type { EmbedFn, Vector } from "./embeddings.js";
import type { Match } from "./matches.js";
import { fitLabels } from "./fit.js";
import { cachedSkills, reportFromSkills } from "./keywords.js";

const SIMILARITY_WEIGHT = 0.6;
const SKILLS_WEIGHT = 0.4;

export async function rankMatches(
  matches: Match[],
  jobTexts: Map<string, string>, // match id -> "title + description"
  resume: string,
  embed: EmbedFn,
  // Optional: where job embeddings come from. Lets the server use only the ones already scored
  // (null = still being scored in the background) so a page never waits for OpenAI.
  jobVectors?: (texts: string[]) => Promise<(Vector | null)[]>,
): Promise<Match[]> {
  if (matches.length === 0) return matches;
  const texts = matches.map((m) => jobTexts.get(m.id) ?? m.title);
  let resumeVec: Vector;
  let jobVecs: (Vector | null)[];
  if (jobVectors) {
    [resumeVec] = await embed([resume]);
    jobVecs = await jobVectors(texts);
  } else {
    [resumeVec, ...jobVecs] = await embed([resume, ...texts]);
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
    const report = reportFromSkills(have, texts[i]);
    const total = report.matched.length + report.missing.length;
    const coverage = total ? report.matched.length / total : 0.5; // job names no known skills: neutral
    const score = SIMILARITY_WEIGHT * spread(similarity[i]) + SKILLS_WEIGHT * coverage;
    return {
      ...m,
      score: Number(score.toFixed(3)),
      similarity: similarity[i] === null ? undefined : Number(similarity[i]!.toFixed(3)),
      skills: { matched: report.matched.length, total, missing: report.missing },
    };
  });
  scored.sort((a, b) => b.score - a.score);

  const labels = fitLabels(scored.map((m) => m.score));
  const ORDER = { strong: 0, good: 1, possible: 2 } as const;
  return scored
    .map((m, i) => {
      // Never call it "Strong" when the job names 4+ tools and you have fewer than half of them.
      const weakSkills = m.skills.total >= 4 && m.skills.matched / m.skills.total < 0.5;
      return { ...m, fit: labels[i] === "strong" && weakSkills ? ("good" as const) : labels[i] };
    })
    // A downgraded job moves below the Strong ones, so the list order agrees with the labels.
    .sort((a, b) => ORDER[a.fit] - ORDER[b.fit] || b.score - a.score);
}
