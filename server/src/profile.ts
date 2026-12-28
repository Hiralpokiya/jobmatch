// Autofill profile: the answers the Chrome extension types into application forms.
// Only these keys are stored; anything else sent to the API is ignored.
import type pg from "pg";
import { Router } from "express";

export const PROFILE_FIELDS = [
  "firstName", "lastName", "email", "phone", "city",
  "linkedin", "github", "portfolio",
  "school", "degree", "major", "gradDate",
  "currentCompany", "currentTitle",
  "authorizedToWork",   // "Yes" / "No"
  "needsSponsorship",   // "Yes" / "No"
  "howHeard",           // e.g. "Company website"
  "yearsExperience",    // e.g. "1.5"
  "veteranStatus",      // "No" / "Yes" / "Decline": only filled if you choose one
  "disabilityStatus",   // "No" / "Yes" / "Decline": only filled if you choose one
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type Profile = Partial<Record<ProfileField, string>>;

// Keeps known keys with string values, trimmed and capped.
export function cleanProfile(input: unknown): Profile {
  const out: Profile = {};
  if (!input || typeof input !== "object") return out;
  for (const key of PROFILE_FIELDS) {
    const v = (input as Record<string, unknown>)[key];
    if (typeof v === "string" && v.trim()) out[key] = v.trim().slice(0, 300);
  }
  return out;
}

export interface ProfileStore {
  get(): Promise<Profile>;
  save(profile: Profile): Promise<Profile>;
}

// One row of autofill answers per person (user_profiles).
export function pgProfileStore(pool: pg.Pool, userId: number): ProfileStore {
  return {
    async get() {
      const { rows } = await pool.query("SELECT data FROM user_profiles WHERE user_id = $1", [userId]);
      return cleanProfile(rows[0]?.data);
    },
    async save(profile) {
      // "Upsert": insert the row the first time, update it after that.
      const { rows } = await pool.query(
        `INSERT INTO user_profiles (user_id, data, updated_at) VALUES ($2, $1, now())
         ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
         RETURNING data`,
        [JSON.stringify(profile), userId],
      );
      return cleanProfile(rows[0].data);
    },
  };
}

//   GET /api/profile  -> your saved answers
//   PUT /api/profile  -> save them (unknown keys are dropped)
export function profileRouter(store: ProfileStore) {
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
      res.json(await store.save(cleanProfile(req.body)));
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });
  return router;
}
