// Scores each match against the resume and sorts best-first.
// The score combines two signals:
//   similarity (60%): how much the whole job text reads like your resume (AI embeddings)
//   skills     (40%): how many of the tools the job names are actually on your resume
// so a job that "sounds" like you but needs a stack you don't have can't come out on top.
import { cosine } from "./similarity.js";
import type { EmbedFn } from "./embeddings.js";
import type { Match } from "./matches.js";
import { fitLabels } from "./fit.js";
import { keywordReport } from "./keywords.js";

const SIMILARITY_WEIGHT = 0.6;
const SKILLS_WEIGHT = 0.4;

export async function rankMatches(
  matches: Match[],
  jobTexts: Map<string, string>, // match id -> "title + description"
  resume: string,
  embed: EmbedFn,
): Promise<Match[]> {
  if (matches.length === 0) return matches;
  const texts = matches.map((m) => jobTexts.get(m.id) ?? m.title);
  const [resumeVec, ...jobVecs] = await embed([resume, ...texts]);
  const similarity = jobVecs.map((v) => cosine(resumeVec, v));

  // Similarity values bunch together (e.g. 0.42-0.55), so spread them over 0..1 within today's list.
  const lo = Math.min(...similarity);
  const hi = Math.max(...similarity);
  const spread = (s: number) => (hi > lo ? (s - lo) / (hi - lo) : 0.5);

  const scored = matches.map((m, i) => {
    const report = keywordReport(resume, texts[i]);
    const total = report.matched.length + report.missing.length;
    const coverage = total ? report.matched.length / total : 0.5; // job names no known skills: neutral
    const score = SIMILARITY_WEIGHT * spread(similarity[i]) + SKILLS_WEIGHT * coverage;
    return {
      ...m,
      score: Number(score.toFixed(3)),
      similarity: Number(similarity[i].toFixed(3)),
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
