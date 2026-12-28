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
import express, { type Router } from "express";
import { collect, type Company } from "./collect.js";
import { buildMatches, optionsKey, parseFilterOptions, DEFAULT_OPTIONS, type FilterOptions, type MatchesResponse, type Stage } from "./matches.js";
import type { Job } from "./models.js";
import { openAIEmbed } from "./embeddings.js";
import { rankMatches } from "./rank.js";
import { fitForScore } from "./fit.js";
import { scorePastedJob, type PastedJob, type ScoreResult } from "./score.js";
import { pgStore, type ApplicationsStore } from "./applications.js";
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
import { loadCollected, saveCollected, type Collected } from "./jobCache.js";
import { clearedCookie, pgUserStore, type User, type UserStore } from "./auth.js";
import { revokeToken } from "./gmail.js";
import { authRouter, requireUser, sessionUser, userOf, type CurrentUser } from "./authRoutes.js";
import { googleConfig, type GoogleConfig } from "./google.js";
import { aiLimit, aiLimitConfig, pgAiUsageStore, type AiLimitConfig, type AiUsageStore } from "./aiLimit.js";
import { pgInboxStore, type InboxStore } from "./inbox.js";
import { inboxRouter } from "./inboxRoutes.js";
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

// Fetching 34 boards takes 10-30 seconds, so keep the raw jobs for 10 minutes.
// Switching a filter pill then only re-runs the (fast) filters, not the download.
let collected: Collected | null = null;
const SAVED_FOR = 60 * 60 * 1000; // a collection saved on disk is reused for an hour after a restart

export const liveLoader: Loader = async (options, fresh, resume) => {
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

// Scores one pasted job against a resume. Tests pass a fake scorer so they never call OpenAI.
export type Scorer = (job: PastedJob, resume: string) => Promise<ScoreResult>;

export const liveScorer: Scorer = async (job, resume) => {
  const apiKey = process.env.OPENAI_API_KEY;
  return scorePastedJob(job, resume, apiKey && resume ? openAIEmbed(apiKey) : null);
};

// The text of a person's active resume (the one used for matching), or null if they have none.
export async function activeResumeText(store: ResumeStore): Promise<string | null> {
  const active = (await store.list()).find((r) => r.isActive);
  return active ? (await store.get(active.id))?.content ?? null : null;
}

// Everything the app needs. All optional: the real server uses Postgres, OpenAI and the job boards;
// tests pass small fakes. Per-person stores are functions of the user id, so every query is scoped to that person.
export interface AppDeps {
  load?: Loader;
  score?: Scorer;
  applications?: (userId: number) => ApplicationsStore;
  resumes?: (userId: number) => ResumeStore;
  connections?: (userId: number) => ConnectionStore;
  profile?: (userId: number) => ProfileStore;
  inbox?: (userId: number) => InboxStore;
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
  let boxPromise: Promise<SecretBox> | null = null;
  const box = deps.secretBox ?? (() => (boxPromise ??= loadSecretBox()));
  const google = deps.google === undefined ? googleConfig() : deps.google;
  const users = deps.users ?? pgUserStore(db());
  const currentUser = deps.currentUser ?? sessionUser(users);
  const aiUsage = deps.aiUsage ?? pgAiUsageStore(db());
  const aiLimits = deps.aiLimits ?? aiLimitConfig();

  const app = express();
  // Behind a hosting proxy (Render), trust its X-Forwarded-* headers so req.secure (Secure cookies)
  // and req.ip (sign-in rate limit) are right. Off locally, where there's no proxy.
  if (process.env.TRUST_PROXY === "1") app.set("trust proxy", 1);
  app.use(express.json());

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

  app.use("/api/applications", forUser((u) => applicationsRouter(applicationsFor(u.id), (jobId) => resumeForJob(u.id, jobId))));
  // Changing your active resume clears your cached matches, so the next load re-scores against it.
  app.use("/api/resumes", forUser((u) => resumesRouter(resumesFor(u.id), async () => clearFor(u.id))));
  app.use("/api/profile", forUser((u) => profileRouter(profileFor(u.id))));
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
    if (!hit || Date.now() - hit.at > TEN_MINUTES) {
      const resume = await activeResumeText(resumesFor(user.id)).catch(() => null);
      hit = { data: await load(options, fresh, resume), at: Date.now() };
      if (cache.size >= 200) cache.delete(cache.keys().next().value!); // drop the oldest entry
      cache.set(key, hit);
    }
    latest.set(user.id, hit.data);
    return hit.data;
  }

  app.get("/api/matches", async (req, res) => {
    try {
      const { allJobs: _all, ...data } = await getData(userOf(res), parseFilterOptions(req.query), req.query.refresh === "1");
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
  // Shown in the hosting logs, so a wrong Google setting is easy to spot.
  const g = googleConfig();
  console.log(g ? `Google sign-in redirect URI: ${g.redirectUri}` : "Google sign-in: not set up (no GOOGLE_CLIENT_ID)");
}
