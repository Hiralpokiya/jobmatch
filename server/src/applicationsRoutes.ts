// HTTP routes for the tracker. A Router is a mini-app we plug into the main app.
//   GET   /api/applications       -> every application, most recently changed first
//   POST  /api/applications       -> save a job { company, title, url, ... }  (201 created, 409 duplicate)
//   PATCH /api/applications/:id   -> move a card { status }                    (200, 400 bad input, 404 no such id)
// When an application becomes "applied", the resume used for it is attached (see resumeForJob in server.ts).
import { Router } from "express";
import { DuplicateError, isStatus, type Application, type ApplicationsStore } from "./applications.js";

// Returns the id of the resume used for a job ("greenhouse:123"), or null if there's none.
export type ResumeForJob = (jobId: string) => Promise<number | null>;

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function applicationsRouter(store: ApplicationsStore, resumeForJob?: ResumeForJob) {
  const router = Router();

  // Applied and no resume recorded yet: record the one used. Never fails the request.
  async function withResume(app: Application): Promise<Application> {
    if (!resumeForJob || app.status !== "applied" || app.resume || !app.source || !app.externalId) return app;
    try {
      const resumeId = await resumeForJob(`${app.source}:${app.externalId}`);
      return (resumeId && (await store.attachResume(app.id, resumeId))) || app;
    } catch {
      return app;
    }
  }

  router.get("/", async (_req, res) => {
    try {
      res.json(await store.list());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/", async (req, res) => {
    const body = req.body ?? {};
    const company = text(body.company);
    const title = text(body.title);
    const url = text(body.url);
    if (!company || !title || !url) {
      res.status(400).json({ error: "company, title and url are required" });
      return;
    }
    if (body.status !== undefined && !isStatus(body.status)) {
      res.status(400).json({ error: "invalid status" });
      return;
    }
    try {
      const created = await store.create({
        company, title, url,
        source: text(body.source),
        externalId: text(body.externalId),
        status: body.status,
        referralContact: text(body.referralContact),
        notes: text(body.notes),
      });
      res.status(201).json(await withResume(created)); // 201 = Created
    } catch (err) {
      if (err instanceof DuplicateError) {
        res.status(409).json({ error: err.message }); // 409 = Conflict
        return;
      }
      res.status(500).json({ error: (err as Error).message });
    }
  });

 router.patch("/:id", async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: "invalid id" });
    return;
  }

  const status = req.body?.status;
  if (!isStatus(status)) {
    res.status(400).json({ error: "invalid status" });
    return;
  }

  try {
    const updated = await store.updateStatus(id, status);
    if (!updated) {
      res.status(404).json({ error: "not found" });
      return;
    }
    res.json(await withResume(updated));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

  return router;
}
