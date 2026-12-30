// Routes for the "apply well" helpers: resume match, honest tailoring, and referrals.
//   GET  /api/jobs/:id           -> one job with its full description (for the job page)
//   GET  /api/jobs/:id/keywords  -> which of the job's skills are on your resume
//   POST /api/jobs/:id/tailor    -> tailored resume text + flags to double-check
//   POST /api/tailor/keywords    -> same keyword check for a pasted job { title, company, description }
//   POST /api/tailor             -> tailor for a pasted job { title, company, description, confirmed }
//   POST /api/ats                -> ATS checklist + score for resume text { text?, jobId? | title, description }
//   POST /api/bullets            -> stronger-bullet suggestions { text?, jobId? | title, description }
//   POST /api/answers            -> AI drafts for open questions { questions, jobId?, company?, title? }
//   GET  /api/connections        -> how many LinkedIn connections are imported
//   POST /api/connections        -> import LinkedIn's Connections.csv (replaces the old list)
//   GET  /api/referrals?company= -> your connections at that company
import express, { Router } from "express";
import { jobKeywords } from "./jobKeywords.js";
import { minYearsRequired } from "./filters.js";
import { tailorResume, type ChatFn } from "./tailor.js";
import { parseConnectionsCsv, type ConnectionStore } from "./connections.js";
import { draftAnswers } from "./answers.js";
import { atsReport } from "./atsCheck.js";
import { suggestBullets } from "./bullets.js";
import type { Job } from "./models.js";

export type JobLookup = (id: string) => Promise<Job | null>;

export interface AssistDeps {
  lookupJob: JobLookup;
  chat: () => ChatFn | null;   // null when there's no OpenAI key
  connections: ConnectionStore;          // the signed-in person's connections
  activeResume: () => Promise<string | null>; // the signed-in person's active resume text
}

export function assistRouter({ lookupJob, chat, connections, activeResume }: AssistDeps) {
  const router = Router();
  const readResume = () => activeResume().catch(() => null);

  // Either the job + your active resume, or the HTTP error to send back.
  type Found = { ok: true; job: Job; resume: string } | { ok: false; status: number; error: string };
  async function jobAndResume(id: string): Promise<Found> {
    const job = await lookupJob(id);
    if (!job) return { ok: false, status: 404, error: "Job not found. Click Run collector to load today's jobs." };
    const resume = await readResume();
    if (!resume) return { ok: false, status: 400, error: "Pick a resume on the Resumes page first." };
    return { ok: true, job, resume };
  }

  router.get("/jobs/:id", async (req, res) => {
    try {
      const job = await lookupJob(req.params.id);
      if (!job) return void res.status(404).json({ error: "Job not found. Click Run collector to load today's jobs." });
      res.json({ ...job, id: `${job.source}:${job.externalId}`, postedAt: job.postedAt?.toISOString() ?? null });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Keywords: the known tools list plus (with OpenAI) every other skill/method the description names.
  const keywordsFor = (resume: string, job: { title: string; description: string }) => jobKeywords(resume, job, chat());
  // Only keywords the job asks for and your resume doesn't show can be confirmed ("I've used this").
  async function confirmedFrom(body: unknown, resume: string, job: { title: string; description: string }) {
    const missing = new Set((await keywordsFor(resume, job)).missing);
    const raw: unknown[] = Array.isArray((body as { confirmed?: unknown })?.confirmed) ? (body as { confirmed: unknown[] }).confirmed : [];
    return raw
      .filter((c): c is { skill: string; note?: unknown } => !!c && typeof (c as { skill?: unknown }).skill === "string" && missing.has((c as { skill: string }).skill))
      .map((c) => ({ skill: c.skill, note: typeof c.note === "string" ? c.note.trim().slice(0, 300) : undefined }))
      .slice(0, 25);
  }
  // A job pasted by you (not one JobMatch collected).
  function pastedJob(body: unknown): { title: string; company: string; description: string } | null {
    const b = (body ?? {}) as Record<string, unknown>;
    const description = typeof b.description === "string" ? b.description.trim().slice(0, 20_000) : "";
    if (description.length < 100) return null;
    const text = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : fallback);
    return { title: text(b.title, "This job"), company: text(b.company, "the company"), description };
  }

  router.get("/jobs/:id/keywords", async (req, res) => {
    try {
      const r = await jobAndResume(req.params.id);
      if (!r.ok) return void res.status(r.status).json({ error: r.error });
      res.json({ ...(await keywordsFor(r.resume, r.job)), jobTitle: r.job.title, minYears: minYearsRequired(r.job.description) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/jobs/:id/tailor", async (req, res) => {
    const chatFn = chat();
    if (!chatFn) return void res.status(400).json({ error: "Add OPENAI_API_KEY to jobmatch/.env to tailor resumes." });
    try {
      const r = await jobAndResume(req.params.id);
      if (!r.ok) return void res.status(r.status).json({ error: r.error });
      res.json(await tailorResume(r.resume, r.job, chatFn, await confirmedFrom(req.body, r.resume, r.job)));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message }); // 502 = the AI service failed, not us
    }
  });

  router.post("/tailor/keywords", express.json({ limit: "200kb" }), async (req, res) => {
    const job = pastedJob(req.body);
    if (!job) return void res.status(400).json({ error: "Paste the job description (at least a few lines)." });
    const resume = await readResume();
    if (!resume) return void res.status(400).json({ error: "Pick a resume on the Resumes page first." });
    try {
      res.json({ ...(await keywordsFor(resume, job)), jobTitle: job.title, minYears: minYearsRequired(job.description) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/tailor", express.json({ limit: "200kb" }), async (req, res) => {
    const chatFn = chat();
    if (!chatFn) return void res.status(400).json({ error: "Add OPENAI_API_KEY to jobmatch/.env to tailor resumes." });
    const job = pastedJob(req.body);
    if (!job) return void res.status(400).json({ error: "Paste the job description (at least a few lines)." });
    const resume = await readResume();
    if (!resume) return void res.status(400).json({ error: "Pick a resume on the Resumes page first." });
    try {
      res.json(await tailorResume(resume, job, chatFn, await confirmedFrom(req.body, resume, job)));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  // The job (a JobMatch job by id, or a pasted one) and the resume text to check (sent, else your active resume).
  type Target = { ok: true; job: { title: string; company: string; description: string }; text: string } | { ok: false; status: number; error: string };
  async function targetOf(body: unknown): Promise<Target> {
    const b = (body ?? {}) as Record<string, unknown>;
    let job: { title: string; company: string; description: string } | null = null;
    if (typeof b.jobId === "string" && b.jobId) {
      const found = await lookupJob(b.jobId);
      if (!found) return { ok: false, status: 404, error: "Job not found. Click Run collector to load today's jobs." };
      job = { title: found.title, company: found.company, description: found.description };
    } else job = pastedJob(body);
    if (!job) return { ok: false, status: 400, error: "Pick a job or paste its description." };
    const text = typeof b.text === "string" && b.text.trim().length > 50 ? b.text.slice(0, 30_000) : await readResume();
    if (!text) return { ok: false, status: 400, error: "Pick a resume on the Resumes page first." };
    return { ok: true, job, text };
  }

  router.post("/ats", express.json({ limit: "200kb" }), async (req, res) => {
    try {
      const t = await targetOf(req.body);
      if (!t.ok) return void res.status(t.status).json({ error: t.error });
      const kw = await keywordsFor(t.text.replace(/\*\*/g, ""), t.job);
      res.json({ ...(await atsReport(t.text, t.job, kw)), matched: kw.matched, missing: kw.missing });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/bullets", express.json({ limit: "200kb" }), async (req, res) => {
    const chatFn = chat();
    if (!chatFn) return void res.status(400).json({ error: "Add OPENAI_API_KEY to jobmatch/.env for bullet suggestions." });
    try {
      const t = await targetOf(req.body);
      if (!t.ok) return void res.status(t.status).json({ error: t.error });
      res.json(await suggestBullets(chatFn, t.text, t.job));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.post("/answers", async (req, res) => {
    const chatFn = chat();
    if (!chatFn) return void res.status(400).json({ error: "Add OPENAI_API_KEY to jobmatch/.env to draft answers." });
    const body = req.body ?? {};
    const questions = Array.isArray(body.questions)
      ? body.questions.filter((q: unknown): q is string => typeof q === "string" && !!q.trim()).map((q: string) => q.trim().slice(0, 500)).slice(0, 10)
      : [];
    if (!questions.length) return void res.status(400).json({ error: "questions are required" });
    const resume = await readResume();
    if (!resume) return void res.status(400).json({ error: "Pick a resume on the Resumes page first." });
    try {
      const job = typeof body.jobId === "string" ? await lookupJob(body.jobId) : null;
      const info = {
        company: job?.company ?? String(body.company ?? "").slice(0, 100),
        title: job?.title ?? String(body.title ?? "").slice(0, 200),
        description: job?.description ?? "",
      };
      res.json({ answers: await draftAnswers(questions, resume, info, chatFn) });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  router.get("/connections", async (_req, res) => {
    try {
      res.json(await connections.summary());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/connections", express.raw({ type: () => true, limit: "10mb" }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) return void res.status(400).json({ error: "No file received" });
    let rows;
    try {
      rows = parseConnectionsCsv(req.body.toString("utf8"));
    } catch (err) {
      return void res.status(400).json({ error: (err as Error).message });
    }
    if (rows.length === 0) return void res.status(400).json({ error: "The file has no connections in it." });
    try {
      res.json({ imported: await connections.replaceAll(rows) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.get("/referrals", async (req, res) => {
    const company = typeof req.query.company === "string" ? req.query.company.trim().slice(0, 200) : "";
    if (!company) return void res.status(400).json({ error: "company is required" });
    try {
      res.json({ company, connections: await connections.atCompany(company) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  return router;
}
