// HTTP routes for the resume library.
//   GET    /api/resumes               -> list (name, filename, size, active)
//   GET    /api/resumes/:id           -> one resume with its full text
//   POST   /api/resumes               -> upload a PDF/.txt (raw body, headers X-Filename + X-Resume-Name)
//   POST   /api/resumes/text          -> save text as a new resume { name, content, forJob? } (e.g. a tailored version)
//   GET    /api/resumes/:id/pdf       -> the resume as a PDF file (for downloading or attaching to applications)
//   PUT    /api/resumes/:id           -> save edits { name, content }
//   POST   /api/resumes/:id/activate  -> score jobs against this resume
//   DELETE /api/resumes/:id
import express, { Router, type Response } from "express";
import { resumeToText, MIN_RESUME_CHARS } from "./resume.js";
import type { Resume, ResumeStore } from "./resumes.js";
import { resumePdf } from "./pdf.js";

const MAX_CHARS = 50_000;

// Called whenever the active resume (or its text) changes, so matching uses the new version.
export type OnActiveChange = (active: Resume | null) => Promise<void>;

// Browsers only allow ASCII in headers, so the web app sends names URI-encoded ("Data%20engineer").
function decodeHeader(value: string | undefined): string {
  try {
    return decodeURIComponent(value ?? "");
  } catch {
    return value ?? "";
  }
}

function parseId(raw: string, res: Response): number | null {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "invalid id" });
    return null;
  }
  return id;
}

// Resumes you upload yourself (the Resumes page). Versions made for one job don't count:
// they're listed with that application instead.
export const MAX_RESUMES = 5;
const TOO_MANY = `You can keep up to ${MAX_RESUMES} resumes. Delete one to add another.`;

export function resumesRouter(store: ResumeStore, onActiveChange: OnActiveChange) {
  const router = Router();
  const fail = (res: Response, err: unknown) => res.status(500).json({ error: (err as Error).message });

  router.get("/", async (_req, res) => {
    try {
      // ?tailored=1: the versions tailored for a job (Tailor page); otherwise your own uploads.
      const all = await store.list();
      res.json(_req.query.tailored === "1" ? all.filter((r) => r.forJob) : all.filter((r) => !r.forJob));
    } catch (err) {
      fail(res, err);
    }
  });

  router.get("/:id", async (req, res) => {
    const id = parseId(req.params.id, res);
    if (id === null) return;
    try {
      const resume = await store.get(id);
      if (!resume) {
        res.status(404).json({ error: "not found" });
        return;
      }
      res.json(resume);
    } catch (err) {
      fail(res, err);
    }
  });

  router.post("/", express.raw({ type: () => true, limit: "5mb" }), async (req, res) => {
    const filename = decodeHeader(req.header("x-filename"));
    const name = decodeHeader(req.header("x-resume-name")).trim() || filename.replace(/\.[^.]+$/, "") || "Resume";
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: "No file received" });
      return;
    }
    try {
      if ((await store.list()).filter((r) => !r.forJob).length >= MAX_RESUMES) return void res.status(400).json({ error: TOO_MANY });
    } catch (err) {
      return void fail(res, err);
    }
    let text: string;
    try {
      text = await resumeToText(req.body, filename);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }
    if (text.length < MIN_RESUME_CHARS) {
      res.status(400).json({ error: "Couldn't read enough text. Is the PDF a scanned image? Try a text-based PDF or a .txt file." });
      return;
    }
    try {
      const created = await store.create(name.slice(0, 80), filename || null, text);
      if (created.isActive) await onActiveChange(created);
      res.status(201).json(created);
    } catch (err) {
      fail(res, err);
    }
  });

  router.post("/text", async (req, res) => {
    const { name, content, forJob } = req.body ?? {};
    if (typeof name !== "string" || !name.trim() || typeof content !== "string") {
      res.status(400).json({ error: "name and content are required" });
      return;
    }
    if (content.trim().length < MIN_RESUME_CHARS || content.length > MAX_CHARS) {
      res.status(400).json({ error: `Resume text must be ${MIN_RESUME_CHARS}-${MAX_CHARS.toLocaleString()} characters` });
      return;
    }
    try {
      const job = typeof forJob === "string" && forJob.trim() ? forJob.trim().slice(0, 200) : null;
      if (!job && (await store.list()).filter((r) => !r.forJob).length >= MAX_RESUMES) return void res.status(400).json({ error: TOO_MANY });
      const created = await store.create(name.trim().slice(0, 80), null, content.trim(), job);
      if (created.isActive) await onActiveChange(created);
      res.status(201).json(created);
    } catch (err) {
      fail(res, err);
    }
  });

  router.get("/:id/pdf", async (req, res) => {
    const id = parseId(req.params.id, res);
    if (id === null) return;
    try {
      const resume = await store.get(id);
      if (!resume) return void res.status(404).json({ error: "not found" });
      // File name from the name on the resume: "HIRAL POKIYA" -> "Hiral_Pokiya_Resume.pdf"
      const person = (resume.content.split("\n")[0] ?? "").trim().toLowerCase().replace(/[^a-z ]/g, "").split(/\s+/).filter(Boolean)
        .slice(0, 3).map((w) => w[0].toUpperCase() + w.slice(1)).join("_"); // a name is 2-3 words
      const filename = `${person || "Resume"}_Resume.pdf`;
      const pdf = await resumePdf(resume.content, resume.name);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
      res.setHeader("X-Filename", filename);
      res.send(pdf);
    } catch (err) {
      fail(res, err);
    }
  });

  router.put("/:id", async (req, res) => {
    const id = parseId(req.params.id, res);
    if (id === null) return;
    const { name, content } = req.body ?? {};
    if (typeof name !== "string" || !name.trim() || typeof content !== "string") {
      res.status(400).json({ error: "name and content are required" });
      return;
    }
    if (content.trim().length < MIN_RESUME_CHARS) {
      res.status(400).json({ error: `Resume text is too short (at least ${MIN_RESUME_CHARS} characters)` });
      return;
    }
    if (content.length > MAX_CHARS) {
      res.status(400).json({ error: "Resume text is too long (max 50,000 characters)" });
      return;
    }
    try {
      const updated = await store.update(id, name.trim().slice(0, 80), content);
      if (!updated) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (updated.isActive) await onActiveChange(updated); // edited the active one: re-score
      res.json(updated);
    } catch (err) {
      fail(res, err);
    }
  });

  router.post("/:id/activate", async (req, res) => {
    const id = parseId(req.params.id, res);
    if (id === null) return;
    try {
      const active = await store.activate(id);
      if (!active) {
        res.status(404).json({ error: "not found" });
        return;
      }
      await onActiveChange(active);
      res.json(active);
    } catch (err) {
      fail(res, err);
    }
  });

  router.delete("/:id", async (req, res) => {
    const id = parseId(req.params.id, res);
    if (id === null) return;
    try {
      const removed = await store.remove(id);
      if (!removed) {
        res.status(404).json({ error: "not found" });
        return;
      }
      if (removed.isActive) await onActiveChange(null); // deleted the active one: no scoring until you pick another
      res.json({ deleted: id });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}
