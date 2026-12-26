// Express API for the dashboard.
//   GET /health        -> { ok: true }
//   GET /api/matches   -> funnel counts + eligible jobs (cached for 10 minutes)
//   POST /api/score    -> filters + match score for one pasted job
//   GET  /api/resume   -> is a resume uploaded, and how long is it
//   POST /api/resume   -> upload a resume (PDF or .txt); it stays until removed
//   DELETE /api/resume -> remove the saved resume
import { readFile, rm, writeFile } from "node:fs/promises";
import express from "express";
import { collect, type Company } from "./collect.js";
import { buildMatches, type MatchesResponse } from "./matches.js";
import { openAIEmbed } from "./embeddings.js";
import { rankMatches } from "./rank.js";
import { fitForScore } from "./fit.js";
import { resumeToText, MIN_RESUME_CHARS } from "./resume.js";
import { scorePastedJob, type PastedJob, type ScoreResult } from "./score.js";

// Load secrets from jobmatch/.env (OPENAI_API_KEY) if the file exists.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url).pathname);
} catch {
  // no .env file: the dashboard still works, just without match scores
}

const TEN_MINUTES = 10 * 60 * 1000;
const RESUME_FILE = new URL("../resume.txt", import.meta.url);

// Loads fresh data. Tests pass a fake loader so they never touch the internet.
export type Loader = () => Promise<MatchesResponse>;

export const liveLoader: Loader = async () => {
  const companies: Company[] = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
  const { jobs, errors } = await collect(companies);
  const result = buildMatches(jobs, companies.length, errors);

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return result;

  // Week 2: score each eligible job against the resume and sort best-first.
  const resume = await readFile(RESUME_FILE, "utf8").catch(() => null);
  if (!resume) {
    result.errors.push("Upload a resume to see match scores");
    return result;
  }
  const jobTexts = new Map(jobs.map((j) => [`${j.source}:${j.externalId}`, `${j.title}\n${j.description}`]));
  try {
    result.matches = await rankMatches(result.matches, jobTexts, resume, openAIEmbed(apiKey));
    result.scored = true;
  } catch (err) {
    result.errors.push(`Scoring skipped: ${(err as Error).message}`);
  }
  return result;
};

// Scores one pasted job. Tests pass a fake scorer so they never call OpenAI.
export type Scorer = (job: PastedJob) => Promise<ScoreResult>;

export const liveScorer: Scorer = async (job) => {
  const resume = await readFile(RESUME_FILE, "utf8").catch(() => "");
  const apiKey = process.env.OPENAI_API_KEY;
  return scorePastedJob(job, resume, apiKey && resume ? openAIEmbed(apiKey) : null);
};

// Details about the uploaded resume (file name, when), saved next to resume.txt.
interface ResumeInfo {
  filename: string;
  characters: number;
  uploadedAt: string;
}

export function createApp(load: Loader = liveLoader, score: Scorer = liveScorer, resumeFile: URL = RESUME_FILE) {
  const infoFile = new URL(resumeFile.href.replace(/\.txt$/, ".json"));
  const app = express();
  app.use(express.json());

  // Simple in-memory cache: fetching 700+ jobs takes a few seconds.
  let cache: { data: MatchesResponse; at: number } | null = null;

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.get("/api/matches", async (req, res) => {
    try {
      const fresh = req.query.refresh === "1";
      if (!cache || fresh || Date.now() - cache.at > TEN_MINUTES) {
        cache = { data: await load(), at: Date.now() };
      }
      res.json(cache.data);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  app.get("/api/resume", async (_req, res) => {
    try {
      const text = await readFile(resumeFile, "utf8");
      const info: Partial<ResumeInfo> = JSON.parse(await readFile(infoFile, "utf8").catch(() => "{}"));
      res.json({
        hasResume: true,
        filename: info.filename ?? "resume.txt",
        characters: text.length,
        uploadedAt: info.uploadedAt ?? null,
      });
    } catch {
      res.json({ hasResume: false, filename: null, characters: 0, uploadedAt: null });
    }
  });

  app.delete("/api/resume", async (_req, res) => {
    await rm(resumeFile, { force: true });
    await rm(infoFile, { force: true });
    cache = null; // matches go back to unscored
    res.json({ hasResume: false });
  });

  app.post("/api/resume", express.raw({ type: () => true, limit: "5mb" }), async (req, res) => {
    const filename = String(req.header("x-filename") ?? "");
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "No file received" });
      return;
    }
    try {
      const text = await resumeToText(req.body, filename);
      if (text.length < MIN_RESUME_CHARS) {
        res.status(400).json({ error: "Couldn't read enough text. Is the PDF a scanned image? Try a text-based PDF or a .txt file." });
        return;
      }
      await writeFile(resumeFile, text);
      const info: ResumeInfo = { filename: filename || "resume", characters: text.length, uploadedAt: new Date().toISOString() };
      await writeFile(infoFile, JSON.stringify(info));
      cache = null; // next /api/matches re-ranks against the new resume
      res.json({ characters: text.length, preview: text.slice(0, 200) });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post("/api/score", async (req, res) => {
    const { title, description, location } = req.body ?? {};
    // Validate input before doing any work: 400 = the client sent something wrong.
    if (typeof title !== "string" || !title.trim() || typeof description !== "string" || !description.trim()) {
      res.status(400).json({ error: "title and description are required" });
      return;
    }
    if (description.length > 20000) {
      res.status(400).json({ error: "description is too long (max 20,000 characters)" });
      return;
    }
    try {
      const result = await score({ title: title.trim(), description, location: typeof location === "string" ? location : "" });
      // Label the pasted job using today's matches (if they've been scored) as the yardstick.
      const todaysScores = (cache?.data.matches ?? []).flatMap((m) => (m.score === undefined ? [] : [m.score]));
      res.json({ ...result, fit: result.score === null ? null : fitForScore(result.score, todaysScores) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return app;
}

export const app = createApp();

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, () => console.log(`API on http://localhost:${port}`));
}
