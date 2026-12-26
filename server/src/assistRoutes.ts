// Routes for the "apply well" helpers: resume match, honest tailoring, and referrals.
//   GET  /api/jobs/:id           -> one job with its full description (for the job page)
//   GET  /api/jobs/:id/keywords  -> which of the job's skills are on your resume
//   POST /api/jobs/:id/tailor    -> tailored resume text + flags to double-check
//   GET  /api/connections        -> how many LinkedIn connections are imported
//   POST /api/connections        -> import LinkedIn's Connections.csv (replaces the old list)
//   GET  /api/referrals?company= -> your connections at that company
import express, { Router } from "express";
import { readFile } from "node:fs/promises";
import { keywordReport } from "./keywords.js";
import { tailorResume, type ChatFn } from "./tailor.js";
import { parseConnectionsCsv, type ConnectionStore } from "./connections.js";
import type { Job } from "./models.js";

export type JobLookup = (id: string) => Promise<Job | null>;

export interface AssistDeps {
  lookupJob: JobLookup;
  chat: () => ChatFn | null;   // null when there's no OpenAI key
  connections: ConnectionStore;
  resumeFile: URL;
}

export function assistRouter({ lookupJob, chat, connections, resumeFile }: AssistDeps) {
  const router = Router();
  const readResume = () => readFile(resumeFile, "utf8").catch(() => null);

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

  router.get("/jobs/:id/keywords", async (req, res) => {
    try {
      const r = await jobAndResume(req.params.id);
      if (!r.ok) return void res.status(r.status).json({ error: r.error });
      res.json(keywordReport(r.resume, `${r.job.title}\n${r.job.description}`));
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
      res.json(await tailorResume(r.resume, r.job, chatFn));
    } catch (err) {
      res.status(502).json({ error: (err as Error).message }); // 502 = the AI service failed, not us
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
