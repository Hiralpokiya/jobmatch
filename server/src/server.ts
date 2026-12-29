// Express API for the dashboard.
//   GET /health        -> { ok: true }
//   GET /api/matches   -> funnel counts + eligible jobs (cached for 10 minutes)
//   GET /api/jobs      -> every collected job with its funnel stage (?stage=all|passed&q=&page=)
//   POST /api/score    -> filters + match score for one pasted job
//   /api/jobs/:id/keywords, /api/jobs/:id/tailor, /api/connections, /api/referrals -> see assistRoutes.ts
//   GET/PUT /api/profile -> autofill answers for the Chrome extension (see profile.ts)
//   GET /api/jobs-by-url -> which job is on a page (for the extension's side panel)
//   GET  /api/resume   -> which resume is used for matching (your active one)
//   /api/applications  -> applications tracker (see applicationsRoutes.ts)
//   /api/resumes       -> resume library; the active one is used for matching (see resumesRoutes.ts)
//   /api/auth/*        -> sign up, sign in, sign out, Google (see authRoutes.ts)
// Everything under /api except /api/auth needs a signed-in user, and only ever sees that user's data.
import { readFile } from "node:fs/promises";
import v8 from "node:v8";
import express, { type Router } from "express";
import { collect, summarizeErrors, type Company, type Keep } from "./collect.js";
import { atsFromUrl, discoverBoards, fetchList, openEntries, toJobs, type ListSource, type SimplifyEntry } from "./sources/simplify.js";
import { roleOf } from "./roles.js";
import { buildMatches, optionsKey, parseFilterOptions, parseSort, sortMatches, DEFAULT_OPTIONS, type FilterOptions, type Match, type MatchesResponse, type Stage } from "./matches.js";
import type { Job } from "./models.js";
import { embedKey, knownVectorsByKey, openAIEmbed, pgEmbedCache, warmVectors } from "./embeddings.js";
import { rankMatches } from "./rank.js";
import { fitForScore } from "./fit.js";
import { scorePastedJob, type PastedJob, type ScoreResult } from "./score.js";
import { appliedMatcher, pgStore, type ApplicationsStore } from "./applications.js";
import { applicationsRouter } from "./applicationsRoutes.js";
import { createPool, migrate } from "./db.js";
import { pgResumeStore, type ResumeStore } from "./resumes.js";
import { resumesRouter } from "./resumesRoutes.js";
import { assistRouter, type JobLookup } from "./assistRoutes.js";
import { openAIChat, type ChatFn } from "./tailor.js";
import { pgConnectionStore, type ConnectionStore } from "./connections.js";
import { pgProfileStore, profileRouter, type ProfileStore } from "./profile.js";
import { boardFromUrl, greenhouseId, jobUrlKey } from "./urls.js";
import { collectAdzuna, type AdzunaSearch } from "./sources/adzuna.js";
import { type Collected } from "./jobCache.js";
import { layeredJobStore, pgJobStore, withAttempts } from "./jobStore.js";
import { clearedCookie, pgUserStore, type User, type UserStore } from "./auth.js";
import { prepareFacts } from "./filters.js";
import { extractSkills } from "./keywords.js";
import { compactText } from "./text.js";
import { revokeToken } from "./gmail.js";
import { authRouter, requireUser, sessionUser, userOf, type CurrentUser } from "./authRoutes.js";
import { googleConfig, type GoogleConfig } from "./google.js";
import { aiLimit, aiLimitConfig, pgAiUsageStore, type AiLimitConfig, type AiUsageStore } from "./aiLimit.js";
import { connectedUsers, pgInboxStore, syncInbox, syncOnce, type InboxStore } from "./inbox.js";
import { inboxRouter } from "./inboxRoutes.js";
import { cleanFilters, pgSettingsStore, settingsRouter, type SettingsStore } from "./settings.js";
import { makePrep, pgPrepStore, type PrepStore } from "./prep.js";
import { workHistoryFromResume } from "./workHistory.js";
import { autoApplicable, linkResolver, noLinks, pgLinkStore, type LinkResolver } from "./applyLinks.js";
import { gradeAnswer, makeQuestions, type Difficulty, type PracticeTarget, type QuestionKind } from "./interview.js";
import { cachedSkills } from "./keywords.js";
import { isDue, isTimeZone, pgDigestStore, pickNew, renderDigest, resendSender, type DigestStore, type SendEmail } from "./digest.js";
import { profileFromResume } from "./resumeProfile.js";
import { loadSecretBox, type SecretBox } from "./secretBox.js";

// Load secrets from jobmatch/.env (OPENAI_API_KEY) if the file exists.
try {
  process.loadEnvFile(new URL("../../.env", import.meta.url).pathname);
} catch {
  // no .env file: the dashboard still works, just without match scores
}

const TEN_MINUTES = 10 * 60 * 1000;

// Loads data for one set of filter options. Tests pass a fake loader so they never touch the internet.
//   fresh = true -> fetch every job board again (the "Run collector" button)
//   resume       -> the signed-in person's active resume text (null = no resume yet: no match scores)
export type Loader = (options: FilterOptions, fresh: boolean, resume: string | null) => Promise<MatchesResponse>;

// The collected jobs live in memory while the server runs, and in Postgres between restarts
// (jobStore.ts). Switching a filter pill only re-runs the (fast) filters, never the download.
let collected: Collected | null = null;
let collecting: Promise<Collected> | null = null;
let lastActivity = 0; // last API call from a signed-in person (for background checks) // one download at a time, shared by everyone waiting
const filtered = new Map<string, MatchesResponse>(); // filter results per collection + filter set
// How often jobs are collected by themselves. AUTO_COLLECT_HOURS (default 3); 0 = only when you click
// Run collector (and a visit still refreshes jobs older than 6 hours).
const AUTO_COLLECT_HOURS = Number(process.env.AUTO_COLLECT_HOURS ?? 6);
const REFRESH_AFTER = (AUTO_COLLECT_HOURS > 0 ? Math.min(AUTO_COLLECT_HOURS, 6) : 6) * 60 * 60 * 1000; // older: refresh in the background

// Collects again in the background once the jobs are older than AUTO_COLLECT_HOURS, checking every
// 10 minutes (so a restart or a sleeping server catches up soon after). Returns the timer.
// Automatic collections (the timer, and a visit to old jobs) don't start right after a collection that
// never finished: that usually means it crashed the server (out of memory), and starting it again on
// every restart is a crash loop. They wait 6 hours; "Run collector" can still start one any time.
const CRASH_BACKOFF = 6 * 3_600_000;
let warnedCrash = 0;
async function mayAutoCollect(): Promise<boolean> {
  const unfinished = await jobStore().unfinishedAttempt?.().catch(() => null);
  if (!unfinished || Date.now() - unfinished.getTime() > CRASH_BACKOFF) return true;
  if (Date.now() - warnedCrash > 3_600_000) {
    warnedCrash = Date.now();
    console.warn(`Auto-collect paused: the collection started ${unfinished.toISOString()} never finished (the server probably ran out of memory). Trying again after ${new Date(unfinished.getTime() + CRASH_BACKOFF).toISOString()}, or click Run collector.`);
  }
  return false;
}
function autoCollect(why: string) {
  void (async () => {
    if (collecting || !(await mayAutoCollect())) return;
    console.log(why);
    await collectNow();
  })().catch((err) => console.warn(`Background collection failed: ${(err as Error).message}`));
}

export function startAutoCollect(hours = AUTO_COLLECT_HOURS): NodeJS.Timeout | null {
  if (!(hours > 0)) return null;
  const check = () => {
    if (collecting || !collected || Date.now() - collected.at < hours * 3_600_000) return;
    autoCollect(`Auto-collect: jobs are ${((Date.now() - collected.at) / 3_600_000).toFixed(1)} hours old, collecting`);
  };
  setTimeout(check, 60_000).unref(); // shortly after starting
  console.log(`Auto-collect: new jobs every ${hours} hours`);
  return setInterval(check, 10 * 60_000).unref() as NodeJS.Timeout;
}

// One database pool for the job store and embedding cache (created on first use).
let sharedPool: ReturnType<typeof createPool> | null = null;
const pool = () => (sharedPool ??= createPool());
const jobStore = () => layeredJobStore(withAttempts(pool(), pgJobStore(pool())));
export const liveEmbed = (apiKey: string) => openAIEmbed(apiKey, fetch, pgEmbedCache(pool()));
// The text a job is scored on: title + the start of the description (the role and requirements are near
// the top; shorter text = cheaper and faster to score thousands of jobs).
const jobText = (j: Job) => `${j.title}\n${j.description.slice(0, 3000)}`;

// Per job, worked out once per collection: its embedding key and the skills it names.
// (Building every job's text again on each page load cost ~100 MB per request with 11,000 jobs.)
const inputs = new WeakMap<Job, { key: string; skills: string[] }>();
// The embedding key comes from the ORIGINAL text (before compactJobs changes punctuation), so every
// score already saved in the database still matches and nothing has to be scored again.
const originalKeys = new WeakMap<Job, string>();
function inputsOf(job: Job) {
  let found = inputs.get(job);
  if (!found) {
    const text = jobText(job);
    found = { key: originalKeys.get(job) ?? embedKey(text), skills: extractSkills(text) };
    inputs.set(job, found);
  }
  return found;
}
// Jobs by match id ("greenhouse:123"), rebuilt when the collection changes.
let index: { at: number; byId: Map<string, Job> } | null = null;
function jobById(c: Collected): Map<string, Job> {
  if (index?.at !== c.at) index = { at: c.at, byId: new Map(c.jobs.map((j) => [`${j.source}:${j.externalId}`, j])) };
  return index.byId;
}
// Smaller copies of what's kept in memory: plain punctuation, capped length (see compactText).
function compactJobs(jobs: Job[], previous?: Map<string, Job>) {
  for (const j of jobs) {
    // Reused from the last collection (already compact): keep its original key, or its score is lost.
    const before = previous?.get(`${j.source}:${j.externalId}`);
    if (before && before.description === j.description && originalKeys.has(before)) {
      originalKeys.set(j, originalKeys.get(before)!);
      continue;
    }
    originalKeys.set(j, embedKey(jobText(j)));
    j.title = compactText(j.title, 300);
    j.description = compactText(j.description);
    j.location = compactText(j.location, 500);
  }
}

// Downloads every job board + Adzuna (10-60 s), keeps the result in memory and saves it to the database.
function collectNow(): Promise<Collected> {
  collecting ??= (async () => {
    const started = Date.now();
    await jobStore().startAttempt?.().catch(() => {});
    try {
      return await collectOnce(started);
    } catch (err) {
      await jobStore().endAttempt?.().catch(() => {}); // failed cleanly (not a crash): fine to try again
      throw err;
    }
  })().finally(() => { collecting = null; });
  return collecting;
}

async function collectOnce(started: number): Promise<Collected> {
  {
    const companies: Company[] = JSON.parse(await readFile(new URL("../companies.json", import.meta.url), "utf8"));
    // Job boards and Adzuna run at the same time.
    const keys = process.env.ADZUNA_APP_ID && process.env.ADZUNA_APP_KEY
      ? { appId: process.env.ADZUNA_APP_ID, appKey: process.env.ADZUNA_APP_KEY }
      : null;
    const searches: AdzunaSearch[] = keys ? JSON.parse(await readFile(new URL("../searches.json", import.meta.url), "utf8")) : [];
    // Jobs from the last collection: descriptions we already have aren't downloaded again.
    const previous = collected ? jobById(collected) : undefined;
    // 1. The SimplifyJobs new-grad / internship lists: their jobs, and the companies they point to.
    const lists = await gatherLists(companies);
    // 2. Every company board (ours + auto-discovered) and Adzuna, at the same time.
    const [boards, adzuna] = await Promise.all([
      collect([...companies, ...lists.discovered], fetch, keepDiscovered, (source, id) => previous?.get(`${source}:${id}`)),
      keys ? collectAdzuna(searches, keys) : Promise.resolve({ jobs: [], errors: [] }),
    ]);
    // 3. A list job that we also got from the company's own board is dropped: the board version has the full description.
    const onBoards = new Set(boards.jobs.map((j) => `${j.source}:${j.externalId}`));
    const fromLists = lists.jobs.filter((j) => {
      const a = atsFromUrl(j.url);
      return !(a?.jobId && onBoards.has(`${a.ats}:${a.jobId}`));
    });
    const jobs = [...boards.jobs, ...adzuna.jobs, ...fromLists];
    compactJobs(jobs, previous);
    const errors = summarizeErrors([...boards.errors, ...adzuna.errors, ...lists.errors]);
    if (errors.length) console.log(`Skipped: ${errors.join("; ")}`);
    console.log(`Lists: ${lists.jobs.length} open jobs (${fromLists.length} kept), ${lists.discovered.length} companies auto-discovered`);
    console.log(`Memory after collecting: ${memoryNote()}`);
    // Safety net: if the job boards were unreachable (network trouble), this run finds far fewer jobs.
    // Don't let a bad run replace a good collection: keep the old jobs and report the problem.
    if (collected && jobs.length < collected.jobs.length * 0.5) {
      await jobStore().endAttempt?.().catch(() => {});
      console.warn(`Collection looks broken (${jobs.length} jobs vs ${collected.jobs.length} before; ${errors.length} boards failed). Keeping the previous jobs.`);
      collected = { ...collected, errors: [`Couldn't refresh jobs just now (${errors.length} job boards failed). Showing the last collection.`, ...collected.errors.filter((e) => !e.startsWith("Couldn't refresh"))] };
      return collected;
    }
    if (!jobs.length) throw new Error(`Couldn't reach any job board (${errors.length} failed). Try again in a minute.`);
    const fresh: Collected = { jobs, errors, companies: companies.length + lists.discovered.length, searches: searches.length, at: Date.now() };
    collected = fresh;
    void prepare(jobs);
    // Shows where the time went, so slow boards are easy to spot.
    const slowest = [...boards.timings].sort((a, b) => b.ms - a.ms).slice(0, 3).map((t) => `${t.name} ${(t.ms / 1000).toFixed(1)}s`).join(", ");
    console.log(`Collected ${jobs.length} jobs in ${((Date.now() - started) / 1000).toFixed(1)}s (slowest: ${slowest})`);
    const saveStart = Date.now();
    await jobStore().save(fresh);
    console.log(`Saved the collection in ${((Date.now() - saveStart) / 1000).toFixed(1)}s`);
    return fresh;
  }
}

// "memory 210 MB (JS heap 150 of 320 MB)": total memory used, and how full Node's JavaScript heap is.
// Render's free plan stops the server at 512 MB total; the JS heap limit is set in package.json (start).
function memoryNote(): string {
  const m = process.memoryUsage();
  const limit = heapLimit();
  return `memory ${Math.round(m.rss / 1e6)} MB (JS heap ${Math.round(m.heapUsed / 1e6)} of ${limit} MB)`;
}
function heapLimit(): number {
  return Math.round(v8.getHeapStatistics().heap_size_limit / 1e6);
}

// Auto-discovered companies: keep only tech roles posted in the last 3 weeks (their boards can be huge).
const DISCOVERED_ROLES = new Set(["Software Engineering", "Data Engineering & Analytics", "Data Science & ML", "Design (UX/UI)", "Product Management", "Security", "IT Operations"]);
const keepDiscovered: Keep = (job) =>
  DISCOVERED_ROLES.has(roleOf(job.title)) && !!job.postedAt && Date.now() - job.postedAt.getTime() <= 21 * 86_400_000;

// Reads the job lists in lists.json (SimplifyJobs). A list that fails is skipped; the rest still work.
async function gatherLists(companies: Company[]): Promise<{ jobs: Job[]; discovered: Company[]; errors: string[] }> {
  const sources: ListSource[] = JSON.parse(await readFile(new URL("../lists.json", import.meta.url), "utf8").catch(() => "[]"));
  const jobs: Job[] = [];
  const entries: SimplifyEntry[] = [];
  const errors: string[] = [];
  await Promise.all(sources.map(async (src) => {
    try {
      const read = () => fetchList(src, fetch, (e) => openEntries([e]).length === 1);
      // GitHub sometimes answers 503 for a moment: one retry after a few seconds.
      const open = await read().catch(async () => {
        await new Promise((r) => setTimeout(r, 5000));
        return read();
      });
      entries.push(...open);
      jobs.push(...toJobs(open, src));
    } catch (err) {
      errors.push((err as Error).message);
    }
  }));
  // Same posting on both lists: keep one.
  const unique = [...new Map(jobs.map((j) => [j.url, j])).values()];
  const max = Number(process.env.DISCOVER_MAX_COMPANIES ?? 120);
  const workdayMax = Number(process.env.DISCOVER_WORKDAY_MAX ?? 30);
  return { jobs: unique, discovered: max > 0 || workdayMax > 0 ? discoverBoards(entries, companies, Math.max(0, max), Math.max(0, workdayMax)) : [], errors };
}

// Loads the saved collection into memory (called once at startup, and on the first request).
export async function warmUp(): Promise<void> {
  if (collected) return;
  const started = Date.now();
  collected = await jobStore().load();
  if (collected) {
    compactJobs(collected.jobs);
    console.log(`Loaded ${collected.jobs.length} saved jobs in ${((Date.now() - started) / 1000).toFixed(1)}s (collected ${new Date(collected.at).toISOString()})`);
    void prepare(collected.jobs);
  }
}

// Reads every job once in the background (level, visa, country, role, skills), so the first
// visitor after a restart or a new collection doesn't wait for it.
async function prepare(jobs: Job[]) {
  const started = Date.now();
  await prepareFacts(jobs, inputsOf);
  console.log(`Prepared ${jobs.length} jobs in ${((Date.now() - started) / 1000).toFixed(1)}s (${memoryNote()})`);
}

export const liveLoader: Loader = async (options, fresh, resume) => {
  if (!collected) await warmUp();
  if (!collected) {
    // Nothing saved yet (first run ever): wait for the download.
    await collectNow();
  } else if (fresh) {
    // "Run collector": start it and answer right away with the current jobs. The page sees
    // `collecting: true`, checks back, and shows the new jobs when the run is done.
    if (!collecting) void collectNow().catch((err) => console.warn(`Collection failed: ${(err as Error).message}`));
  } else if (Date.now() - collected.at > REFRESH_AFTER && !collecting) {
    // Old but usable: answer now with what we have, and refresh in the background for next time.
    autoCollect("Jobs are old: collecting in the background");
  }
  if (!collected) throw new Error("No jobs collected yet.");
  const { jobs } = collected;
  // Filtering doesn't depend on who's asking, so one result per filter set is shared by everyone
  // until the jobs change. Each person then gets their own copy to rank against their resume.
  const key = `${collected.at}|${optionsKey(options)}`;
  let base = filtered.get(key);
  if (!base) {
    if (filtered.size >= 50) filtered.clear();
    // Companies the collector couldn't read are for the logs, not the Jobs page (see collectNow).
    base = buildMatches(jobs, collected.companies, [], options);
    base.updatedAt = new Date(collected.at).toISOString(); // when these jobs were collected (not when this page was built)
    base.searches = collected.searches;
    filtered.set(key, base);
  }
  const result: MatchesResponse = { ...base, errors: [...base.errors], collecting: !!collecting };

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return result;

  // Week 2: score each eligible job against the resume and sort best-first.
  if (!resume) {
    result.errors.push("Upload a resume to see match scores");
    return result;
  }
  // Every job gets a match score. Job embeddings come only from what's already scored (memory or database),
  // so this never waits for OpenAI; the rest are scored in the background and show up on the next load.
  const byId = jobById(collected);
  const prepared = {
    key: (id: string) => { const j = byId.get(id); return j ? inputsOf(j).key : ""; },
    skills: (id: string) => { const j = byId.get(id); return j ? inputsOf(j).skills : []; },
  };
  try {
    const store = pgEmbedCache(pool());
    let pending = 0;
    const ids = result.matches.map((m) => m.id);
    result.matches = await rankMatches(result.matches, prepared, resume, liveEmbed(apiKey), async (keys) => {
      const vectors = await knownVectorsByKey(keys, store);
      // Texts are built only for the jobs still to be scored, and only while they're being scored.
      const missing = ids.flatMap((id, i): [string, string][] => (vectors[i] || !byId.has(id) ? [] : [[keys[i], jobText(byId.get(id)!)]]));
      pending = missing.length;
      if (missing.length) void warmVectors(apiKey, missing, store).catch((err) => console.warn(`Background scoring stopped: ${(err as Error).message}`));
      return vectors;
    });
    result.pendingScores = pending;
    result.scored = true;
  } catch (err) {
    result.errors.push(`Scoring skipped: ${(err as Error).message}`);
  }
  return result;
};

// Finds a collected job by id (for tailoring). Tests pass their own.
export const liveLookup: JobLookup = async (id) => {
  if (!collected) await warmUp().catch(() => {}); // right after a restart
  return collected?.jobs.find((j) => `${j.source}:${j.externalId}` === id) ?? null;
};

// Finds a collected job by the address of the page you're on (for the extension's side panel).
export type UrlLookup = (url: string) => Promise<Job | null>;
export const liveUrlLookup: UrlLookup = async (url) => {
  if (!collected) await warmUp().catch(() => {});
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

// Scores one pasted job against a resume. Tests pass a fake scorer so they never call OpenAI.
export type Scorer = (job: PastedJob, resume: string) => Promise<ScoreResult>;

export const liveScorer: Scorer = async (job, resume) => {
  const apiKey = process.env.OPENAI_API_KEY;
  return scorePastedJob(job, resume, apiKey && resume ? liveEmbed(apiKey) : null);
};

// The text of a person's active resume (the one used for matching), or null if they have none.
export async function activeResumeText(store: ResumeStore): Promise<string | null> {
  const active = (await store.list()).find((r) => r.isActive);
  return active ? (await store.get(active.id))?.content ?? null : null;
}

// Everything the app needs. All optional: the real server uses Postgres, OpenAI and the job boards;
// tests pass small fakes. Per-person stores are functions of the user id, so every query is scoped to that person.
export interface AppDeps {
  links?: LinkResolver;         // finds the company link behind Adzuna links (none in tests)
  load?: Loader;
  score?: Scorer;
  applications?: (userId: number) => ApplicationsStore;
  resumes?: (userId: number) => ResumeStore;
  connections?: (userId: number) => ConnectionStore;
  profile?: (userId: number) => ProfileStore;
  inbox?: (userId: number) => InboxStore;
  connectedUsers?: () => Promise<{ id: number; email: string }[]>; // people with Gmail connected
  settings?: (userId: number) => SettingsStore;
  prep?: (userId: number) => PrepStore; // interview prep pages
  digest?: DigestStore;            // daily new-matches email settings
  sendEmail?: SendEmail | null;    // null = email not set up (no RESEND_API_KEY)
  appUrl?: string;                 // links in emails
  secretBox?: () => Promise<SecretBox>;   // encrypts the Gmail refresh token
  users?: UserStore;
  currentUser?: CurrentUser;     // tests: a fixed user instead of looking up the session cookie
  aiUsage?: AiUsageStore;
  aiLimits?: AiLimitConfig;
  google?: GoogleConfig | null;
  fetchFn?: typeof fetch;        // for Google sign-in (tests fake it)
  lookupJob?: JobLookup;
  chat?: () => ChatFn | null;
  lookupUrl?: UrlLookup;
}

export function createApp(deps: AppDeps = {}) {
  const load = deps.load ?? liveLoader;
  const score = deps.score ?? liveScorer;
  // One shared Postgres pool, only made if some real store needs it.
  let pool: ReturnType<typeof createPool> | null = null;
  const db = () => (pool ??= createPool());
  const applicationsFor = deps.applications ?? ((id: number) => pgStore(db(), id));
  const resumesFor = deps.resumes ?? ((id: number) => pgResumeStore(db(), id));
  const connectionsFor = deps.connections ?? ((id: number) => pgConnectionStore(db(), id));
  const profileFor = deps.profile ?? ((id: number) => pgProfileStore(db(), id));
  const inboxFor = deps.inbox ?? ((id: number) => pgInboxStore(db(), id));
  const settingsFor = deps.settings ?? ((id: number) => pgSettingsStore(db(), id));
  let boxPromise: Promise<SecretBox> | null = null;
  const box = deps.secretBox ?? (() => (boxPromise ??= loadSecretBox()));
  const google = deps.google === undefined ? googleConfig() : deps.google;
  const users = deps.users ?? pgUserStore(db());
  const currentUser = deps.currentUser ?? sessionUser(users);
  const aiUsage = deps.aiUsage ?? pgAiUsageStore(db());
  const aiLimits = deps.aiLimits ?? aiLimitConfig();
  const links = deps.links ?? (process.env.VITEST ? noLinks : linkResolver(pgLinkStore(db())));

  const app = express();
  // Behind a hosting proxy (Render), trust its X-Forwarded-* headers so req.secure (Secure cookies)
  // and req.ip (sign-in rate limit) are right. Off locally, where there's no proxy.
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use(express.json());
  app.use("/api", (_req, _res, next) => { lastActivity = Date.now(); next(); });

  // Match results per person and filter set (ranking depends on each person's resume), kept 10 minutes.
  const cache = new Map<string, { data: MatchesResponse; at: number }>();
  const latest = new Map<number, MatchesResponse>(); // each person's most recent results (match labels for the extension)
  const clearFor = (userId: number) => {
    for (const key of cache.keys()) if (key.startsWith(`${userId}|`)) cache.delete(key);
    latest.delete(userId);
  };

  // Builds a router for the signed-in person on each request, e.g. their own applications store.
  const forUser = (make: (user: User) => Router) =>
    (req: express.Request, res: express.Response, next: express.NextFunction) => make(userOf(res))(req, res, next);

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  // Signing in and out works without an account; everything after this line needs one.
  app.use("/api/auth", authRouter({ users, currentUser, google, fetchFn: deps.fetchFn }));
  app.use("/api", requireUser(currentUser));

  // The resume used when you apply: the version tailored for that job, or else a copy of your
  // active resume as it is right now (so editing or deleting it later doesn't change old applications).
  async function resumeForJob(userId: number, jobId: string): Promise<number | null> {
    const store = resumesFor(userId);
    const tailored = await store.forJob(jobId);
    if (tailored) return tailored.id;
    const active = (await store.list()).find((r) => r.isActive && !r.forJob);
    const full = active ? await store.get(active.id) : null;
    if (!full) return null;
    return (await store.create(full.name, full.filename, full.content, jobId)).id;
  }
  // DELETE /api/account { email } -> deletes your account and all your data right away.
  // You type your email to confirm, so a stray click (or another site) can't do it.
  app.delete("/api/account", async (req, res) => {
    const user = userOf(res);
    if (String(req.body?.email ?? "").trim().toLowerCase() !== user.email) {
      return void res.status(400).json({ error: "Type your account email to confirm." });
    }
    try {
      // Cancel Gmail access at Google first (best effort), then delete everything.
      const inbox = inboxFor(user.id);
      const account = await inbox.account().catch(() => null);
      if (account) {
        const token = await box().then((b) => b.open(account.sealedToken)).catch(() => null);
        if (token) await revokeToken(token, deps.fetchFn);
      }
      await users.deleteUser(user.id);
      res.setHeader("Set-Cookie", clearedCookie(req.secure));
      res.json({ deleted: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // ---- Interview prep (one per application; made by AI, checked against your resume) ----
  const prepFor = deps.prep ?? ((id: number) => pgPrepStore(db(), id));
  const appIdOf = (raw: string) => (/^\d{1,12}$/.test(raw) ? Number(raw) : null);
  app.get("/api/applications/:id/prep", async (req, res) => {
    const id = appIdOf(req.params.id);
    if (!id) return res.status(400).json({ error: "invalid id" });
    try {
      const prep = await prepFor(userOf(res).id).get(id);
      prep ? res.json(prep) : res.status(404).json({ error: "No prep yet" });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  app.post("/api/applications/:id/prep", aiLimit(aiUsage, "prep", aiLimits), async (req, res) => {
    const user = userOf(res);
    const id = appIdOf(req.params.id);
    if (!id) return res.status(400).json({ error: "invalid id" });
    try {
      const application = (await applicationsFor(user.id).list()).find((a) => a.id === id);
      if (!application) return res.status(404).json({ error: "No such application" });
      const chat = (deps.chat ?? liveChat)();
      if (!chat) return res.status(503).json({ error: "AI isn't set up on this server (OPENAI_API_KEY)." });
      // The resume used for this application, else the one you match with.
      const resume = application.resume
        ? (await resumesFor(user.id).get(application.resume.id))?.content ?? null
        : await activeResumeText(resumesFor(user.id));
      if (!resume) return res.status(400).json({ error: "Add a resume first (Resumes page)." });
      const job = application.source && application.externalId
        ? await (deps.lookupJob ?? liveLookup)(`${application.source}:${application.externalId}`).catch(() => null)
        : null;
      const prep = await makePrep(chat, { title: application.title, company: application.company, description: job?.description ?? "" }, resume);
      await prepFor(user.id).save(id, prep);
      res.json(prep);
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // ---- Interview practice (mock interviews, skill practice, prep sheet for any job) ----
  // The job to practise for: one JobMatch collected ({ jobId }), a pasted one ({ title, company, description }),
  // a role ({ title } only), or skills ({ skills: [...] }).
  async function practiceTarget(body: any): Promise<PracticeTarget | null> {
    const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const skills = Array.isArray(body?.skills) ? body.skills.map((x: unknown) => text(x, 60)).filter(Boolean).slice(0, 8) : [];
    if (typeof body?.jobId === "string" && body.jobId) {
      const job = await (deps.lookupJob ?? liveLookup)(body.jobId).catch(() => null);
      if (!job) return null;
      return { title: job.title, company: job.company, description: job.description, skills };
    }
    const title = text(body?.title, 200);
    if (!title && !skills.length) return null;
    return { title: title || "Software engineer", company: text(body?.company, 200) || undefined, description: text(body?.description, 20_000) || undefined, skills };
  }
  const practiceChat = () => (deps.chat ?? liveChat)();
  const NO_AI = "AI isn't set up on this server (OPENAI_API_KEY).";
  const NO_RESUME = "Add a resume first (Resumes page).";

  // Your jobs, read from your resume, for the Profile page's Work history (you check and save them).
  app.post("/api/profile/work-history/from-resume", aiLimit(aiUsage, "answers", aiLimits), async (_req, res) => {
    const chat = practiceChat();
    if (!chat) return res.status(503).json({ error: NO_AI });
    try {
      const resume = await activeResumeText(resumesFor(userOf(res).id));
      if (!resume) return res.status(400).json({ error: NO_RESUME });
      res.json({ workHistory: await workHistoryFromResume(chat, resume) });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get("/api/interview/skills", async (_req, res) => {
    const resume = await activeResumeText(resumesFor(userOf(res).id)).catch(() => null);
    res.json({ resume: resume ? cachedSkills(resume) : [] });
  });

  app.post("/api/interview/questions", aiLimit(aiUsage, "interview", aiLimits), async (req, res) => {
    const chat = practiceChat();
    if (!chat) return res.status(503).json({ error: NO_AI });
    try {
      const target = await practiceTarget(req.body);
      if (!target) return res.status(400).json({ error: "Pick a job, type a role, or choose skills." });
      const resume = await activeResumeText(resumesFor(userOf(res).id));
      if (!resume) return res.status(400).json({ error: NO_RESUME });
      const kind: QuestionKind = ["technical", "behavioral", "mixed"].includes(req.body?.kind) ? req.body.kind : "mixed";
      const difficulty: Difficulty | undefined = ["easy", "medium", "hard"].includes(req.body?.difficulty) ? req.body.difficulty : undefined;
      const count = Math.min(10, Math.max(1, Number.parseInt(String(req.body?.count ?? 5), 10) || 5));
      const questions = await makeQuestions(chat, target, resume, { kind, count, difficulty });
      // The context goes back to the browser so each answer is graded against the same job.
      res.json({ questions, context: { title: target.title, company: target.company ?? null, description: target.description?.slice(0, 2500) ?? null, skills: target.skills ?? [] } });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.post("/api/interview/grade", aiLimit(aiUsage, "interview", aiLimits), async (req, res) => {
    const chat = practiceChat();
    if (!chat) return res.status(503).json({ error: NO_AI });
    const question = typeof req.body?.question === "string" ? req.body.question.trim().slice(0, 500) : "";
    const answer = typeof req.body?.answer === "string" ? req.body.answer.trim().slice(0, 4000) : "";
    if (!question || answer.length < 2) return res.status(400).json({ error: "Write an answer first." });
    try {
      const resume = await activeResumeText(resumesFor(userOf(res).id));
      if (!resume) return res.status(400).json({ error: NO_RESUME });
      const c = req.body?.context ?? {};
      const text = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : undefined);
      const context: PracticeTarget = {
        title: text(c.title, 200) || "Software engineer", company: text(c.company, 200), description: text(c.description, 2500),
        skills: Array.isArray(c.skills) ? c.skills.filter((x: unknown) => typeof x === "string").slice(0, 8).map((x: string) => x.slice(0, 60)) : [],
      };
      res.json(await gradeAnswer(chat, { question, answer, context }, resume));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // Prep sheet for any job (not saved; the one for an application is, see /api/applications/:id/prep).
  app.post("/api/interview/prep", aiLimit(aiUsage, "prep", aiLimits), async (req, res) => {
    const chat = practiceChat();
    if (!chat) return res.status(503).json({ error: NO_AI });
    try {
      const target = await practiceTarget(req.body);
      if (!target) return res.status(400).json({ error: "Pick a job or paste a job description." });
      const resume = await activeResumeText(resumesFor(userOf(res).id));
      if (!resume) return res.status(400).json({ error: NO_RESUME });
      res.json(await makePrep(chat, { title: target.title, company: target.company ?? "the company", description: target.description ?? "" }, resume));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.use("/api/applications", forUser((u) => applicationsRouter(applicationsFor(u.id), (jobId) => resumeForJob(u.id, jobId))));
  // Changing your active resume clears your cached matches, so the next load re-scores against it.
  app.use("/api/resumes", forUser((u) => resumesRouter(resumesFor(u.id), async () => clearFor(u.id))));
  // GET /api/profile/suggestions -> autofill details read from your active resume (for the setup step).
  app.get("/api/profile/suggestions", async (_req, res) => {
    try {
      const text = await activeResumeText(resumesFor(userOf(res).id)).catch(() => null);
      res.json(text ? profileFromResume(text) : {});
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  app.use("/api/profile", forUser((u) => profileRouter(profileFor(u.id))));
  app.use("/api/settings", forUser((u) => settingsRouter(settingsFor(u.id))));
  // Gmail inbox. Sorting unclear emails with AI counts as one AI use per check, within the daily limit.
  app.use("/api", forUser((u) => inboxRouter({
    user: u,
    inbox: inboxFor(u.id),
    applications: applicationsFor(u.id),
    google,
    box,
    chat: (deps.chat ?? liveChat)(),
    allowAI: async () => aiLimits.unlimited.has(u.email) || (await aiUsage.increment(u.id, "inbox")) <= aiLimits.perDay,
    fetchFn: deps.fetchFn,
  })));

  // GET /api/jobs-by-url?url=... -> the job on that page, and its match label if it's on today's list.
  // Used by the extension's side panel. Unknown pages still return a guessed company name.
  const lookupUrl = deps.lookupUrl ?? liveUrlLookup;
  app.get("/api/jobs-by-url", async (req, res) => {
    const url = typeof req.query.url === "string" ? req.query.url.slice(0, 2000) : "";
    if (!url) return void res.status(400).json({ error: "url is required" });
    const user = userOf(res);
    const resumes = resumesFor(user.id);
    try {
      const job = await lookupUrl(url);
      if (!job) return void res.json({ found: false, board: boardFromUrl(url) });
      const id = `${job.source}:${job.externalId}`;
      const match = latest.get(user.id)?.matches.find((m) => m.id === id || m.postings.some((p) => jobUrlKey(p.url) === jobUrlKey(job.url)));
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

  // AI features count toward the daily limit before they run.
  app.post("/api/jobs/:id/tailor", aiLimit(aiUsage, "tailor", aiLimits));
  app.post("/api/tailor", aiLimit(aiUsage, "tailor", aiLimits));
  app.post("/api/answers", aiLimit(aiUsage, "answers", aiLimits));
  app.use("/api", forUser((u) => assistRouter({
    lookupJob: deps.lookupJob ?? liveLookup,
    chat: deps.chat ?? liveChat,
    connections: connectionsFor(u.id),
    activeResume: () => activeResumeText(resumesFor(u.id)),
  })));

  // Results for one person and the filter pills they have on. Changing a pill = new key = rebuild.
  async function getData(user: User, options: FilterOptions = DEFAULT_OPTIONS, fresh = false): Promise<MatchesResponse> {
    const key = `${user.id}|${optionsKey(options)}`;
    if (fresh) cache.clear(); // new jobs for everyone
    let hit = cache.get(key);
    // Results with scores still coming in are kept only 1 minute, so new labels show up soon.
    const maxAge = hit?.data.pendingScores ? 60_000 : TEN_MINUTES;
    if (!hit || Date.now() - hit.at > maxAge) {
      const resume = await activeResumeText(resumesFor(user.id)).catch(() => null);
      hit = { data: await load(options, fresh, resume), at: Date.now() };
      if (cache.size >= 200) cache.delete(cache.keys().next().value!); // drop the oldest entry
      cache.set(key, hit);
    }
    latest.set(user.id, hit.data);
    return hit.data;
  }

  // ---- Daily "new matches" email ----
  const digestStore = () => deps.digest ?? pgDigestStore(db());
  const sendEmail: SendEmail | null = deps.sendEmail !== undefined ? deps.sendEmail
    : process.env.RESEND_API_KEY ? resendSender(process.env.RESEND_API_KEY) : null;
  const appUrl = (deps.appUrl ?? process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL ?? "http://localhost:5173").replace(/\/+$/, "");

  // Your saved filters and resume, minus jobs you applied to: what's new since `since`.
  async function digestFor(user: User, filters: unknown, since: Date) {
    const [data, apps] = await Promise.all([
      getData(user, cleanFilters(filters) ?? DEFAULT_OPTIONS),
      applicationsFor(user.id).list().catch(() => []),
    ]);
    const applied = appliedMatcher(apps, jobUrlKey);
    const fresh = pickNew(data.matches.filter((m) => !applied(m)), since);
    const all = data.matches.filter((m) => !applied(m) && m.postedAt && new Date(m.postedAt) >= since && (!m.fit || m.fit !== "possible")).length;
    return renderDigest({ name: user.name, jobs: fresh, more: Math.max(0, all - fresh.length), appUrl });
  }
  const DAY = 24 * 3_600_000;
  // Since the last email (looking back at most 2 days), or the last 24 hours for the first one.
  const sinceFor = (sentAt: Date | null, now: Date) =>
    new Date(sentAt ? Math.max(sentAt.getTime(), now.getTime() - 2 * DAY) : now.getTime() - DAY);

  app.get("/api/digest", async (_req, res) => {
    try {
      res.json({ ...(await digestStore().get(userOf(res).id)), available: !!sendEmail, to: userOf(res).email });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  app.put("/api/digest", express.json(), async (req, res) => {
    const { enabled, hour, timeZone } = req.body ?? {};
    if (typeof enabled !== "boolean" || !Number.isInteger(hour) || hour < 0 || hour > 23 || !isTimeZone(timeZone)) {
      return res.status(400).json({ error: "Expected enabled (true/false), hour (0-23) and a time zone" });
    }
    try {
      await digestStore().save(userOf(res).id, { enabled, hour, timeZone });
      res.json({ ...(await digestStore().get(userOf(res).id)), available: !!sendEmail, to: userOf(res).email });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  // One round: everyone whose hour it is. The server runs it every 10 minutes; tests call it directly.
  app.locals.sendDigests = async (now = new Date()) => {
    if (!sendEmail) return { sent: 0, skipped: 0 };
    let sent = 0, skipped = 0;
    for (const u of await digestStore().enabledUsers()) {
      if (!isDue(u, now)) continue;
      try {
        const user: User = { id: u.id, email: u.email, name: u.name, hasPassword: false, hasGoogle: false };
        const email = await digestFor(user, u.filters, sinceFor(u.sentAt, now));
        // Nothing new: no email (but count today as done, so it doesn't try again every 10 minutes).
        if (email.subject !== "No new job matches today") {
          await sendEmail({ to: u.email, ...email });
          sent++;
        } else skipped++;
        await digestStore().markSent(u.id, now);
      } catch (err) {
        console.warn(`Daily email for user ${u.id} failed: ${(err as Error).message}`);
      }
    }
    return { sent, skipped };
  };

  app.get("/api/matches", async (req, res) => {
    try {
      const user = userOf(res);
      const [{ allJobs: _all, matches: all, ...data }, apps] = await Promise.all([
        getData(user, parseFilterOptions(req.query), req.query.refresh === "1"),
        applicationsFor(user.id).list().catch(() => []),
      ]);
      // Jobs you already applied to don't take up space here (they're on the Applications page).
      const applied = appliedMatcher(apps, jobUrlKey);
      const notApplied = all.filter((m) => !applied(m));
      const hiddenApplied = all.length - notApplied.length;
      // Adzuna links lead through Adzuna first: swap in the company's own link where it's known.
      const linkOf = (m: Match) => m.postings?.[0]?.url ?? m.url;
      const { direct, pending: pendingLinks } = await links.lookup(notApplied.map(linkOf), 4000).catch(() => ({ direct: new Map<string, string>(), pending: 0 }));
      const withLinks = notApplied.map((m) => (direct.has(linkOf(m)) ? { ...m, directUrl: direct.get(linkOf(m))! } : m));
      // ?autoReady=1: only jobs auto-apply can fill and submit (the company's own application form).
      const matches = req.query.autoReady === "1" ? withLinks.filter((m) => autoApplicable(m.directUrl ?? linkOf(m))) : withLinks;
      // One page of jobs (?page=1&pageSize=10&sort=strongNew), sorted on the server. Without pageSize: all of them.
      const sorted = sortMatches(matches, parseSort(req.query.sort));
      const size = Math.min(100, Math.max(1, Number.parseInt(String(req.query.pageSize ?? ""), 10) || sorted.length || 1));
      const pages = Math.max(1, Math.ceil(sorted.length / size));
      const page = Math.min(pages, Math.max(1, Number.parseInt(String(req.query.page ?? "1"), 10) || 1));
      res.json({ ...data, matches: sorted.slice((page - 1) * size, page * size), total: sorted.length, page, pageSize: size, hiddenApplied, pendingLinks });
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
      const rows = (await getData(userOf(res), parseFilterOptions(req.query))).allJobs ?? [];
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

  // Which resume is used for matching (your active one in the resume library).
  app.get("/api/resume", async (_req, res) => {
    try {
      const active = (await resumesFor(userOf(res).id).list()).find((r) => r.isActive);
      res.json(active
        ? { hasResume: true, filename: `${active.name}${active.filename ? ` (${active.filename})` : ""}`, characters: active.characters, uploadedAt: active.updatedAt }
        : { hasResume: false, filename: null, characters: 0, uploadedAt: null });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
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
    const user = userOf(res);
    try {
      const resume = (await activeResumeText(resumesFor(user.id)).catch(() => null)) ?? "";
      const result = await score({ title: title.trim(), description, location: typeof location === "string" ? location : "" }, resume);
      // Label the pasted job using today's matches (if they've been scored) as the yardstick.
      // A pasted job only has raw similarity, so compare it with today's raw similarity values.
      const todaysScores = (latest.get(user.id)?.matches ?? [])
        .flatMap((m) => (m.similarity === undefined ? [] : [m.similarity]))
        .sort((a, b) => b - a);
      res.json({ ...result, fit: result.score === null ? null : fitForScore(result.score, todaysScores) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Background Gmail checking: every few minutes, read new job emails for everyone who connected Gmail,
  // so the Inbox and Applications stay up to date without anyone clicking "Check for new email".
  // Returns a function that runs one round (tests call it directly; the server runs it on a timer).
  const checkAllInboxes = async () => {
    if (!google) return { users: 0, added: 0 };
    const people = await (deps.connectedUsers ?? (() => connectedUsers(db())))();
    let added = 0;
    for (const u of people) {
      try {
        const r = await syncOnce(u.id, async () => syncInbox({
          inbox: inboxFor(u.id), applications: applicationsFor(u.id), google, box: await box(),
          chat: (deps.chat ?? liveChat)(),
          allowAI: async () => aiLimits.unlimited.has(u.email) || (await aiUsage.increment(u.id, "inbox")) <= aiLimits.perDay,
          fetchFn: deps.fetchFn,
        }));
        added += r?.added ?? 0;
      } catch (err) {
        console.warn(`Background Gmail check failed for user ${u.id}: ${(err as Error).message}`);
      }
    }
    return { users: people.length, added };
  };
  app.locals.checkAllInboxes = checkAllInboxes;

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
    // Load the saved jobs now, so the first visitor doesn't wait for it.
    await warmUp().catch((err) => console.warn(`Saved jobs not loaded: ${(err as Error).message}`));
  } catch (err) {
    console.warn(`Database not updated: ${(err as Error).message}. Is Docker running? (docker compose up -d)`);
  } finally {
    await migrationPool.end();
  }
  // Hosted: also serve the built web app from this server, so the site and API share one address
  // (sign-in cookies just work). Any path that isn't /api/... gets index.html (the React app routes it).
  if (process.env.WEB_DIST) {
    const dist = new URL(process.env.WEB_DIST, `file://${process.cwd()}/`).pathname;
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^\/(?!api\/|health$).*/, (_req, res) => res.sendFile(`${dist.replace(/\/$/, "")}/index.html`));
  }
  // Locally 127.0.0.1 = only this computer can connect. Hosted, HOST=0.0.0.0 so the host's proxy can reach it.
  const host = process.env.HOST ?? "127.0.0.1";
  app.listen(port, host, () => console.log(`API on http://${host === "0.0.0.0" ? "localhost" : host}:${port}`));
  // Free hosting puts the server to sleep after 15 idle minutes (then the next visit waits ~50 s).
  // Hosted, it visits its own public address every 10 minutes so it never counts as idle.
  // RENDER_EXTERNAL_URL is set by Render; KEEP_AWAKE=0 turns this off.
  const publicUrl = (process.env.PUBLIC_URL ?? process.env.RENDER_EXTERNAL_URL)?.replace(/\/+$/, "");
  if (publicUrl && process.env.KEEP_AWAKE !== "0") {
    setInterval(() => {
      fetch(`${publicUrl}/health`, { signal: AbortSignal.timeout(30_000) }).catch(() => {});
    }, 10 * 60 * 1000).unref();
    console.log(`Keep-awake: visiting ${publicUrl}/health every 10 minutes`);
  }
  startAutoCollect();
  // Daily new-matches emails (only when RESEND_API_KEY is set).
  if (process.env.RESEND_API_KEY) {
    const round = () => (app.locals.sendDigests as () => Promise<{ sent: number; skipped: number }>)()
      .then((r) => { if (r.sent || r.skipped) console.log(`Daily emails: ${r.sent} sent, ${r.skipped} with nothing new`); })
      .catch((err) => console.warn(`Daily emails failed: ${(err as Error).message}`));
    setTimeout(round, 90_000);
    setInterval(round, 60 * 60_000).unref(); // once an hour is enough: each person's email is due in one hour of the day
    console.log("Daily emails: on");
  }
  // Background Gmail checking. INBOX_CHECK_MINUTES (default 3); 0 turns it off.
  // Background Gmail checks: every INBOX_CHECK_MINUTES (default 3) while someone is using JobMatch,
  // otherwise once an hour. The free database (Neon) only stops counting compute time after 5 idle
  // minutes, so checking every 3 minutes around the clock used up its monthly allowance.
  const every = Number(process.env.INBOX_CHECK_MINUTES ?? 3);
  if (googleConfig() && every > 0) {
    let lastIdleRound = 0;
    const round = () => {
      const active = Date.now() - lastActivity < 30 * 60_000;
      if (!active && Date.now() - lastIdleRound < 60 * 60_000) return;
      if (!active) lastIdleRound = Date.now();
      return (app.locals.checkAllInboxes as () => Promise<{ users: number; added: number }>)()
        .then((r) => { if (r.added) console.log(`Background Gmail check: ${r.added} new job emails for ${r.users} people`); })
        .catch((err) => console.warn(`Background Gmail check failed: ${(err as Error).message}`));
    };
    setTimeout(round, 30_000); // first round shortly after starting
    setInterval(round, every * 60_000).unref();
    console.log(`Gmail: checking connected inboxes every ${every} minutes while JobMatch is in use, hourly otherwise`);
  }
  // Shown in the hosting logs, so a wrong Google setting is easy to spot.
  const g = googleConfig();
  console.log(g ? `Google sign-in redirect URI: ${g.redirectUri}` : "Google sign-in: not set up (no GOOGLE_CLIENT_ID)");
}
