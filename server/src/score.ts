// "Score any job": run the filters and the resume match on one pasted job.
import { evaluate, type FilterResult } from "./filters.js";
import { cosine } from "./similarity.js";
import type { EmbedFn } from "./embeddings.js";

export interface PastedJob {
  title: string;
  description: string;
  location?: string;
}

export interface ScoreResult extends FilterResult {
  score: number | null; // null when no OpenAI key is set
  fit?: "strong" | "good" | "possible" | null; // compared with today's matches
}

export async function scorePastedJob(job: PastedJob, resume: string, embed: EmbedFn | null): Promise<ScoreResult> {
  const result = evaluate({
    source: "greenhouse", // not used by the filters; pasted jobs have no source
    externalId: "pasted",
    company: "",
    title: job.title,
    location: job.location ?? "",
    remote: /remote/i.test(job.location ?? ""),
    url: "",
    description: job.description,
    postedAt: null,
  });
  if (!embed) return { ...result, score: null };
  const [resumeVec, jobVec] = await embed([resume, `${job.title}\n${job.description}`]);
  return { ...result, score: Number(cosine(resumeVec, jobVec).toFixed(3)) };
}
