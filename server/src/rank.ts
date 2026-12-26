// Scores each match against the resume and sorts best-first.
import { cosine } from "./similarity.js";
import type { EmbedFn } from "./embeddings.js";
import type { Match } from "./matches.js";
import { fitLabels } from "./fit.js";

export async function rankMatches(
  matches: Match[],
  jobTexts: Map<string, string>, // match id -> "title + description"
  resume: string,
  embed: EmbedFn,
): Promise<Match[]> {
  if (matches.length === 0) return matches;
  const [resumeVec, ...jobVecs] = await embed([resume, ...matches.map((m) => jobTexts.get(m.id) ?? m.title)]);
  const ranked = matches
    .map((m, i) => ({ ...m, score: Number(cosine(resumeVec, jobVecs[i]).toFixed(3)) }))
    .sort((a, b) => b.score - a.score);
  const labels = fitLabels(ranked.map((m) => m.score));
  return ranked.map((m, i) => ({ ...m, fit: labels[i] }));
}
