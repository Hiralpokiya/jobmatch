// Express API for the dashboard.
//   GET /health        -> { ok: true }
//   GET /api/matches   -> funnel counts + eligible jobs (cached for 10 minutes)
//   POST /api/score    -> filters + match score for one pasted job
//   GET  /api/resume   -> is a resume uploaded, and how long is it
//   POST /api/resume   -> upload a resume (PDF or .txt); matches re-rank against it
import { readFile, stat, writeFile } from "node:fs/promises";
import express from "express";
import { collect, type Company } from "./collect.js";
import { buildMatches, type MatchesResponse } from "./matches.js";
import { openAIEmbed } from "./embeddings.js";
import { rankMatches } from "./rank.js";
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
  const resume = await readFile(RESUME_FILE, "utf8");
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
  const resume = await readFile(RESUME_FILE, "utf8");
  const apiKey = process.env.OPENAI_API_KEY;
  return scorePastedJob(job, resume, apiKey ? openAIEmbed(apiKey) : null);
};

export function createApp(load: Loader = liveLoader, score: Scorer = liveScorer, resumeFile: URL = RESUME_FILE) {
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
      const [text, info] = await Promise.all([readFile(resumeFile, "utf8"), stat(resumeFile)]);
      res.json({ hasResume: true, characters: text.length, updatedAt: info.mtime.toISOString() });
    } catch {
      res.json({ hasResume: false, characters: 0, updatedAt: null });
    }
  });

  // The browser sends the file's raw bytes as the body, and its name in the X-Filename header.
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
      res.json(await score({ title: title.trim(), description, location: typeof location === "string" ? location : "" }));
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
