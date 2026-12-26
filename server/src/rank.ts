// Scores each match against the resume and sorts best-first.
import { cosine } from "./similarity.js";
import type { EmbedFn } from "./embeddings.js";
import type { Match } from "./matches.js";

export async function rankMatches(
  matches: Match[],
  jobTexts: Map<string, string>, // match id -> "title + description"
  resume: string,
  embed: EmbedFn,
): Promise<Match[]> {
  if (matches.length === 0) return matches;
  const [resumeVec, ...jobVecs] = await embed([resume, ...matches.map((m) => jobTexts.get(m.id) ?? m.title)]);
  return matches
    .map((m, i) => ({ ...m, score: Number(cosine(resumeVec, jobVecs[i]).toFixed(3)) }))
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
}
