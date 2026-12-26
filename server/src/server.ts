// Express API for the dashboard.
//   GET /health        -> { ok: true }
//   GET /api/matches   -> funnel counts + eligible jobs (cached for 10 minutes)
import { readFile } from "node:fs/promises";
import express from "express";
import { collect, type Company } from "./collect.js";
import { buildMatches, type MatchesResponse } from "./matches.js";
import { openAIEmbed } from "./embeddings.js";
import { rankMatches } from "./rank.js";

// Load secrets from jobmatch/.env (OPENAI_API_KEY) if the file exists.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url).pathname);
} catch {
  // no .env file: the dashboard still works, just without match scores
}

const TEN_MINUTES = 10 * 60 * 1000;

// Loads fresh data. Tests pass a fake loader so they never touch the internet.
export type Loader = () => Promise<MatchesResponse>;

export const liveLoader: Loader = async () => {
  const companies: Company[] = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
  const { jobs, errors } = await collect(companies);
  const result = buildMatches(jobs, companies.length, errors);

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return result;

  // Week 2: score each eligible job against the resume and sort best-first.
  const resume = await readFile(new URL("../resume.txt", import.meta.url), "utf8");
  const jobTexts = new Map(jobs.map((j) => [`${j.source}:${j.externalId}`, `${j.title}\n${j.description}`]));
  try {
    result.matches = await rankMatches(result.matches, jobTexts, resume, openAIEmbed(apiKey));
    result.scored = true;
  } catch (err) {
    result.errors.push(`Scoring skipped: ${(err as Error).message}`);
  }
  return result;
};

export function createApp(load: Loader = liveLoader) {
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

  return app;
}

export const app = createApp();

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT ?? 4000);
  app.listen(port, () => console.log(`API on http://localhost:${port}`));
}
