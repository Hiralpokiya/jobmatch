// Remembers each person's job-list filters and sort order (GET/PUT /api/settings).
import { Router } from "express";
import type pg from "pg";
import { parseFilterOptions, parseSort, type FilterOptions, type Sort } from "./matches.js";

export interface Settings {
  filters: FilterOptions | null;
  sort: Sort | null;
  onboarded?: boolean; // finished (or skipped) the setup after sign-up
}

export interface SettingsStore {
  get(): Promise<Settings>;
  save(s: Settings): Promise<void>;
  setOnboarded(done: boolean): Promise<void>;
}

export function pgSettingsStore(pool: pg.Pool, userId: number): SettingsStore {
  return {
    async get() {
      const { rows } = await pool.query("SELECT filters, sort, onboarded_at FROM user_settings WHERE user_id = $1", [userId]);
      return { filters: rows[0]?.filters ?? null, sort: rows[0]?.sort ?? null, onboarded: !!rows[0]?.onboarded_at };
    },
    async save(s) {
      await pool.query(
        `INSERT INTO user_settings (user_id, filters, sort, updated_at) VALUES ($1, $2, $3, now())
         ON CONFLICT (user_id) DO UPDATE SET filters = EXCLUDED.filters, sort = EXCLUDED.sort, updated_at = now()`,
        [userId, s.filters ? JSON.stringify(s.filters) : null, s.sort],
      );
    },
    async setOnboarded(done) {
      await pool.query(
        `INSERT INTO user_settings (user_id, onboarded_at) VALUES ($1, CASE WHEN $2 THEN now() END)
         ON CONFLICT (user_id) DO UPDATE SET onboarded_at = CASE WHEN $2 THEN now() END`,
        [userId, done],
      );
    },
  };
}

// Filters arrive as JSON from the browser; run them through the same checks as the URL version,
// so only known values are ever stored.
export function cleanFilters(input: unknown): FilterOptions | null {
  if (!input || typeof input !== "object") return null;
  const f = input as Record<string, unknown>;
  const join = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string").join(",") : "");
  return parseFilterOptions({
    levels: join(f.levels), countries: join(f.countries), workTypes: join(f.workTypes), roles: join(f.roles),
    off: join(f.off), posted: f.postedWithinHours ?? "", roleMode: f.roleMode,
  });
}

export function settingsRouter(store: SettingsStore) {
  const router = Router();
  router.get("/", async (_req, res) => {
    try {
      res.json(await store.get());
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  router.put("/", async (req, res) => {
    try {
      const settings: Settings = { filters: cleanFilters(req.body?.filters), sort: req.body?.sort ? parseSort(req.body.sort) : null };
      await store.save(settings);
      res.json(settings);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  // POST /api/settings/onboarded { done } -> setup finished or skipped (done=false: show it again, "Redo setup")
  router.post("/onboarded", async (req, res) => {
    try {
      await store.setOnboarded(req.body?.done !== false);
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  return router;
}
