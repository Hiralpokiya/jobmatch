// HTTP routes for the tracker. A Router is a mini-app we plug into the main app.
//   GET   /api/applications       -> every application, most recently changed first
//   POST  /api/applications       -> save a job { company, title, url, ... }  (201 created, 409 duplicate)
//   PATCH /api/applications/:id   -> move a card { status }                    (200, 400 bad input, 404 no such id)
import { Router } from "express";
import { DuplicateError, isStatus, type ApplicationsStore } from "./applications.js";

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

export function applicationsRouter(store: ApplicationsStore) {
  const router = Router();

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
      res.status(201).json(created); // 201 = Created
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
    res.json(updated);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

  return router;
}
