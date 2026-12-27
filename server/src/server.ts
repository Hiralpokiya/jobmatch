// Express API for the dashboard.
//   GET /health        -> { ok: true }
//   GET /api/matches   -> funnel counts + eligible jobs (cached for 10 minutes)
//   GET /api/jobs      -> every collected job with its funnel stage (?stage=all|passed&q=&page=)
//   POST /api/score    -> filters + match score for one pasted job
//   /api/jobs/:id/keywords, /api/jobs/:id/tailor, /api/connections, /api/referrals -> see assistRoutes.ts
//   GET/PUT /api/profile -> autofill answers for the Chrome extension (see profile.ts)
//   GET /api/jobs-by-url -> which job is on a page (for the extension's side panel)
//   GET  /api/resume   -> is a resume uploaded, and how long is it
//   POST /api/resume   -> upload a resume (PDF or .txt); it stays until removed
//   DELETE /api/resume -> remove the saved resume
//   /api/applications  -> applications tracker (see applicationsRoutes.ts)
//   /api/resumes       -> resume library; the active one is copied to resume.txt for scoring (see resumesRoutes.ts)
import { readFile, rm, writeFile } from "node:fs/promises";
import express from "express";
import { collect, type Company } from "./collect.js";
import { buildMatches, optionsKey, parseFilterOptions, DEFAULT_OPTIONS, type FilterOptions, type MatchesResponse, type Stage } from "./matches.js";
import type { Job } from "./models.js";
import { openAIEmbed } from "./embeddings.js";
import { rankMatches } from "./rank.js";
import { fitForScore } from "./fit.js";
import { resumeToText, MIN_RESUME_CHARS } from "./resume.js";
import { scorePastedJob, type PastedJob, type ScoreResult } from "./score.js";
import { pgStore, type ApplicationsStore } from "./applications.js";
import { applicationsRouter } from "./applicationsRoutes.js";
import { createPool, migrate } from "./db.js";
import { pgResumeStore, type Resume, type ResumeStore } from "./resumes.js";
import { resumesRouter } from "./resumesRoutes.js";
import { assistRouter, type JobLookup } from "./assistRoutes.js";
import { openAIChat, type ChatFn } from "./tailor.js";
import { pgConnectionStore, type ConnectionStore } from "./connections.js";
import { pgProfileStore, profileRouter, type ProfileStore } from "./profile.js";
import { boardFromUrl, greenhouseId, jobUrlKey } from "./urls.js";
import { collectAdzuna, type AdzunaSearch } from "./sources/adzuna.js";
import { loadCollected, saveCollected, type Collected } from "./jobCache.js";

// Load secrets from jobmatch/.env (OPENAI_API_KEY) if the file exists.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url).pathname);
} catch {
  // no .env file: the dashboard still works, just without match scores
}

const TEN_MINUTES = 10 * 60 * 1000;
const RESUME_FILE = new URL("../resume.txt", import.meta.url);

// Loads data for one set of filter options. Tests pass a fake loader so they never touch the internet.
//   fresh = true -> fetch every job board again (the "Run collector" button)
export type Loader = (options: FilterOptions, fresh: boolean) => Promise<MatchesResponse>;

// Fetching 34 boards takes 10-30 seconds, so keep the raw jobs for 10 minutes.
// Switching a filter pill then only re-runs the (fast) filters, not the download.
let collected: Collected | null = null;
const SAVED_FOR = 60 * 60 * 1000; // a collection saved on disk is reused for an hour after a restart

export const liveLoader: Loader = async (options, fresh) => {
  // After a restart, reuse the last collection from disk instead of downloading everything again.
  if (!collected && !fresh) collected = await loadCollected(SAVED_FOR);
  // Download again only when you click Run collector, or the last collection is over an hour old.
  if (!collected || fresh || Date.now() - collected.at > SAVED_FOR) {
    const started = Date.now();
    const companies: Company[] = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
    // Job boards and Adzuna run at the same time.
    const keys = process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY
      ? { appId: process.env.ADZUNA_APP_ID, appKey: process.env.ADZUNA_APP_KEY }
      : null;
    const searches: AdzunaSearch[] = keys ? JSON.parse(await readFile(new URL("../searches.json", import.meta.url), "utf8")) : [];
    const [boards, adzuna] = await Promise.all([
      collect(companies),
      keys ? collectAdzuna(searches, keys) : Promise.resolve({ jobs: [], errors: [] }),
    ]);
    const jobs = [...boards.jobs, ...adzuna.jobs];
    collected = { jobs, errors: [...boards.errors, ...adzuna.errors], companies: companies.length, searches: searches.length, at: Date.now() };
    await saveCollected(collected).catch(() => {});
    // Shows where the time went, so slow boards are easy to spot.
    const slowest = [...boards.timings].sort((a, b) => b.ms - a.ms).slice(0, 3).map((t) => `${t.name} ${(t.ms / 1000).toFixed(1)}s`).join(", ");
    console.log(`Collected ${jobs.length} jobs in ${((Date.now() - started) / 1000).toFixed(1)}s (slowest: ${slowest})`);
  }
  const { jobs } = collected;
  const result = buildMatches(jobs, collected.companies, [...collected.errors], options);
  result.searches = collected.searches;

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return result;

  // Week 2: score each eligible job against the resume and sort best-first.
  const resume = await readFile(RESUME_FILE, "utf8").catch(() => null);
  if (!resume) {
    result.errors.push("Upload a resume to see match scores");
    return result;
  }
  // OpenAI takes a limited amount of text per request; past ~400 jobs we'd go over it (and it costs more).
  const MAX_TO_SCORE = 400;
  if (result.matches.length > MAX_TO_SCORE) {
    result.errors.push(`Match labels skipped: ${result.matches.length} jobs is too many to score. Turn a rule back on to see them`);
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

// Finds a collected job by id (for tailoring). Tests pass their own.
export const liveLookup: JobLookup = async (id) => collected?.jobs.find((j) => `${j.source}:${j.externalId}` === id) ?? null;

// Finds a collected job by the address of the page you're on (for the extension's side panel).
export type UrlLookup = (url: string) => Promise<Job | null>;
export const liveUrlLookup: UrlLookup = async (url) => {
  const jobs = collected?.jobs ?? [];
  const gh = greenhouseId(url);
  if (gh) {
    const byId = jobs.find((j) => j.source === "greenhouse" && j.externalId === gh);
    if (byId) return byId;
  }
  const key = jobUrlKey(url);
  return key ? jobs.find((j) => jobUrlKey(j.url) === key) ?? null : null;
};

const liveChat = (): ChatFn | null => (process.env.OPENAI_API_KEY ? openAIChat(process.env.OPENAI_API_KEY) : null);

// Optional pieces tests can replace.
export interface Extras {
  lookupJob?: JobLookup;
  chat?: () => ChatFn | null;
  connections?: ConnectionStore;
  profile?: ProfileStore;
  lookupUrl?: UrlLookup;
}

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

export function createApp(
  load: Loader = liveLoader,
  score: Scorer = liveScorer,
  resumeFile: URL = RESUME_FILE,
  applications?: ApplicationsStore,
  resumes?: ResumeStore,
  extras: Extras = {},
) {
  // One shared pool for all stores (only created when a real store is needed).
  const pool = !applications || !resumes || !extras.connections || !extras.profile ? createPool() : null;
  applications ??= pgStore(pool!);
  resumes ??= pgResumeStore(pool!);
  const connections = extras.connections ?? pgConnectionStore(pool!);
  const profile = extras.profile ?? pgProfileStore(pool!);

  const infoFile = new URL(resumeFile.href.replace(/\.txt$/, ".json"));
  const app = express();
  app.use(express.json());

  // Simple in-memory cache: fetching 700+ jobs takes a few seconds.
  let cache: { data: MatchesResponse; at: number; key: string } | null = null;

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api/applications", applicationsRouter(applications));

  // The active resume is mirrored into resume.txt, which the matcher already reads.
  async function onActiveResumeChange(active: Resume | null) {
    if (active) {
      await writeFile(resumeFile, active.content);
      const info: ResumeInfo = { filename: `${active.name}${active.filename ? ` (${active.filename})` : ""}`, characters: active.content.length, uploadedAt: active.updatedAt };
      await writeFile(infoFile, JSON.stringify(info));
    } else {
      await rm(resumeFile, { force: true });
      await rm(infoFile, { force: true });
    }
    cache = null; // next /api/matches re-scores against the new resume
  }
  app.use("/api/resumes", resumesRouter(resumes, onActiveResumeChange));
  app.use("/api/profile", profileRouter(profile));

  // GET /api/jobs-by-url?url=... -> the job on that page, and its match label if it's on today's list.
  // Used by the extension's side panel. Unknown pages still return a guessed company name.
  const lookupUrl = extras.lookupUrl ?? liveUrlLookup;
  app.get("/api/jobs-by-url", async (req, res) => {
    const url = typeof req.query.url === "string" ? req.query.url.slice(0, 2000) : "";
    if (!url) return void res.status(400).json({ error: "url is required" });
    try {
      const job = await lookupUrl(url);
      if (!job) return void res.json({ found: false, board: boardFromUrl(url) });
      const id = `${job.source}:${job.externalId}`;
      const match = cache?.data.matches.find((m) => m.id === id || m.postings.some((p) => jobUrlKey(p.url) === jobUrlKey(job.url)));
      // The resume to attach: the version tailored for this job if there is one, else the one used for matching.
      const tailored = (await resumes.forJob(match?.id ?? id).catch(() => null)) ?? (match ? null : await resumes.forJob(id).catch(() => null));
      res.json({
        found: true,
        job: { id: match?.id ?? id, company: job.company, title: job.title, location: job.location, url: job.url },
        onList: !!match,
        fit: match?.fit ?? null,
        tailoredResume: tailored ? { id: tailored.id, name: tailored.name } : null,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  app.use("/api", assistRouter({
    lookupJob: extras.lookupJob ?? liveLookup,
    chat: extras.chat ?? liveChat,
    connections,
    resumeFile,
  }));

  // Results for the filter pills you have on right now. Changing a pill = new key = rebuild.
  async function getData(options: FilterOptions = DEFAULT_OPTIONS, fresh = false): Promise<MatchesResponse> {
    const key = optionsKey(options);
    if (!cache || fresh || cache.key !== key || Date.now() - cache.at > TEN_MINUTES) {
      cache = { data: await load(options, fresh), at: Date.now(), key };
    }
    return cache.data;
  }

  app.get("/api/matches", async (req, res) => {
    try {
      const { allJobs: _all, ...data } = await getData(parseFilterOptions(req.query), req.query.refresh === "1");
      res.json(data); // everything except the big all-jobs list
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Browse the whole funnel, 50 jobs at a time.
  //   stage=all     -> all collected jobs
  //   stage=passed  -> only jobs that passed the level/visa rules
  //   q=react       -> search company, title, location and reasons
  app.get("/api/jobs", async (req, res) => {
    const PAGE_SIZE = 50;
    const stage = req.query.stage === "passed" ? "passed" : "all";
    const q = typeof req.query.q === "string" ? req.query.q.trim().toLowerCase().slice(0, 100) : "";
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1);
    try {
      const rows = (await getData(parseFilterOptions(req.query))).allJobs ?? [];
      const passed: Stage[] = ["filtered", "shortlisted"];
      const filtered = rows.filter((j) =>
        (stage === "all" || passed.includes(j.stage)) &&
        (!q || `${j.company} ${j.title} ${j.location} ${j.reasons.join(" ")}`.toLowerCase().includes(q)),
      );
      const counts = {
        blocked: rows.filter((j) => j.stage === "blocked").length,
        filtered: rows.filter((j) => j.stage === "filtered").length,
        shortlisted: rows.filter((j) => j.stage === "shortlisted").length,
      };
      res.json({
        total: filtered.length,
        page,
        pageSize: PAGE_SIZE,
        counts,
        jobs: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      });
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
      // A pasted job only has raw similarity, so compare it with today's raw similarity values.
      const todaysScores = (cache?.data.matches ?? [])
        .flatMap((m) => (m.similarity === undefined ? [] : [m.similarity]))
        .sort((a, b) => b - a);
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
  // Create any missing tables/columns before serving, so new features work without manual SQL.
  const migrationPool = createPool();
  try {
    const files = await migrate(migrationPool);
    console.log(`Database ready (${files.length} schema files checked)`);
  } catch (err) {
    console.warn(`Database not updated: ${(err as Error).message}. Is Docker running? (docker compose up -d)`);
  } finally {
    await migrationPool.end();
  }
  // 127.0.0.1 = only this computer can connect (your profile has your phone and email).
  app.listen(port, "127.0.0.1", () => console.log(`API on http://localhost:${port}`));
}
