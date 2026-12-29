// Applications tracker: the data shape, validation, and the Postgres store.
import type pg from "pg";

export const STATUSES = ["saved", "referral_asked", "applied", "interview", "offer", "rejected"] as const;
export type Status = (typeof STATUSES)[number];

export interface Application {
  id: number;
  company: string;
  title: string;
  url: string;
  source: string | null;
  externalId: string | null;
  status: Status;
  referralContact: string | null;
  notes: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resume: { id: number; name: string } | null; // the resume used for this application
}

export interface NewApplication {
  company: string;
  title: string;
  url: string;
  source?: string | null;
  externalId?: string | null;
  status?: Status;
  referralContact?: string | null;
  notes?: string | null;
}

// Everything the routes need from storage. Tests pass an in-memory fake;
// the real server passes pgStore(pool). Same idea as fetchFn in the collectors.
export interface ApplicationsStore {
  list(): Promise<Application[]>;
  create(input: NewApplication): Promise<Application>;
  updateStatus(id: number, status: Status): Promise<Application | null>; // null = no such id
  attachResume(id: number, resumeId: number): Promise<Application | null>;
}

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

// Thrown when the same posting URL is saved twice (Postgres error code 23505 = unique_violation).
export class DuplicateError extends Error {}

// Postgres columns are snake_case; our TypeScript is camelCase. Convert one row.
function fromRow(r: Record<string, any>): Application {
  return {
    id: Number(r.id), // BIGSERIAL comes back as a string; our ids are small, so Number is safe
    company: r.company,
    title: r.title,
    url: r.url,
    source: r.source,
    externalId: r.external_id,
    status: r.status,
    referralContact: r.referral_contact,
    notes: r.notes,
    appliedAt: r.applied_at ? new Date(r.applied_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    resume: r.resume_id ? { id: Number(r.resume_id), name: r.resume_name ?? "Resume" } : null,
  };
}

// Adds the resume's name to rows from a query named "a" (a CTE or the table itself).
const WITH_RESUME = "SELECT a.*, r.name AS resume_name FROM a LEFT JOIN resumes r ON r.id = a.resume_id";

// Every query includes "user_id = <you>", so one person can never see or change another's rows.
export function pgStore(pool: pg.Pool, userId: number): ApplicationsStore {
  return {
    async list() {
      const { rows } = await pool.query(`SELECT a.*, r.name AS resume_name FROM applications a LEFT JOIN resumes r ON r.id = a.resume_id
         WHERE a.user_id = $1 ORDER BY a.updated_at DESC`, [userId]);
      return rows.map(fromRow);
    },

    async create(a) {
      const status = a.status ?? "saved";
      try {
        // $1, $2 ... are placeholders. pg sends the values separately from the SQL,
        // so a job title like  '); DROP TABLE applications; --  is just text. Never build SQL with `${}`.
        const { rows } = await pool.query(
          `INSERT INTO applications (company, title, url, source, external_id, status, referral_contact, notes, applied_at, user_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $6 = 'applied' THEN now() END, $9)
           RETURNING *`,
          [a.company, a.title, a.url, a.source ?? null, a.externalId ?? null, status, a.referralContact ?? null, a.notes ?? null, userId],
        );
        return fromRow(rows[0]);
      } catch (err) {
        if ((err as { code?: string }).code === "23505") throw new DuplicateError("This job is already in your tracker");
        throw err;
      }
    },

    async updateStatus(id, status) {
      // COALESCE keeps the first applied date if you move a card back and forth.
      const { rows } = await pool.query(
        `WITH a AS (
           UPDATE applications
              SET status = $2,
                  applied_at = CASE WHEN $2 = 'applied' THEN COALESCE(applied_at, now()) ELSE applied_at END,
                  updated_at = now()
            WHERE id = $1 AND user_id = $3
            RETURNING *)
         ${WITH_RESUME}`,
        [id, status, userId],
      );
      return rows[0] ? fromRow(rows[0]) : null;
    },

    async attachResume(id, resumeId) {
      // The resume must belong to the same person (checked in the WHERE).
      const { rows } = await pool.query(
        `WITH a AS (
           UPDATE applications SET resume_id = $2
            WHERE id = $1 AND user_id = $3 AND EXISTS (SELECT 1 FROM resumes WHERE id = $2 AND user_id = $3)
            RETURNING *)
         ${WITH_RESUME}`,
        [id, resumeId, userId],
      );
      return rows[0] ? fromRow(rows[0]) : null;
    },
  };
}

// Jobs you've applied to (or moved past that: interview, offer, rejected) are hidden from the Jobs list.
// "Saved" and "Referral asked" stay: you haven't applied yet.
export const DONE: Status[] = ["applied", "interview", "offer", "rejected"];
export function appliedMatcher(apps: Application[], urlKey: (url: string) => string | null) {
  const done = apps.filter((a) => DONE.includes(a.status));
  const ids = new Set(done.flatMap((a) => (a.source && a.externalId ? [`${a.source}:${a.externalId}`] : [])));
  const urls = new Set(done.flatMap((a) => { const k = urlKey(a.url); return k ? [k] : []; }));
  return (m: { id: string; url: string; postings?: { url: string }[] }) =>
    ids.has(m.id) || [m.url, ...(m.postings ?? []).map((p) => p.url)].some((u) => { const k = urlKey(u); return !!k && urls.has(k); });
}
