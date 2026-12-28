// Resume library: several resumes (one per target role), one of them active.
import type pg from "pg";

export interface ResumeSummary {
  id: number;
  name: string;
  filename: string | null;
  characters: number;
  isActive: boolean;
  forJob: string | null; // the job a tailored version was made for, e.g. "lever:abc"
  updatedAt: string;
}

export interface Resume extends ResumeSummary {
  content: string;
}

export interface ResumeStore {
  list(): Promise<ResumeSummary[]>;                                     // no content: the list stays small
  get(id: number): Promise<Resume | null>;
  create(name: string, filename: string | null, content: string, forJob?: string | null): Promise<Resume>;
  forJob(jobId: string): Promise<ResumeSummary | null>;                 // newest version tailored for that job
  update(id: number, name: string, content: string): Promise<Resume | null>;
  remove(id: number): Promise<Resume | null>;                           // returns what was deleted
  activate(id: number): Promise<Resume | null>;
}

function fromRow(r: Record<string, any>): Resume {
  return {
    id: Number(r.id),
    name: r.name,
    filename: r.filename,
    content: r.content ?? "",
    characters: Number(r.characters ?? r.content?.length ?? 0),
    isActive: r.is_active,
    forJob: r.for_job ?? null,
    updatedAt: new Date(r.updated_at).toISOString(),
  };
}

// Every query is limited to one person's resumes (user_id).
export function pgResumeStore(pool: pg.Pool, userId: number): ResumeStore {
  return {
    async list() {
      // length(content) is computed in Postgres, so we don't send every resume's full text.
      const { rows } = await pool.query(
        "SELECT id, name, filename, length(content) AS characters, is_active, for_job, updated_at FROM resumes WHERE user_id = $1 ORDER BY is_active DESC, updated_at DESC",
        [userId],
      );
      return rows.map((r) => {
        const { content: _c, ...summary } = fromRow(r);
        return summary;
      });
    },

    async get(id) {
      const { rows } = await pool.query("SELECT * FROM resumes WHERE id = $1 AND user_id = $2", [id, userId]);
      return rows[0] ? fromRow(rows[0]) : null;
    },

    async create(name, filename, content, forJob = null) {
      // Your first uploaded resume becomes active automatically (never a copy made for one job).
      const { rows } = await pool.query(
        `INSERT INTO resumes (name, filename, content, is_active, for_job, user_id)
         VALUES ($1, $2, $3, $4::text IS NULL AND NOT EXISTS (SELECT 1 FROM resumes WHERE is_active AND user_id = $5), $4, $5)
         RETURNING *`,
        [name, filename, content, forJob, userId],
      );
      return fromRow(rows[0]);
    },

    async forJob(jobId) {
      const { rows } = await pool.query(
        "SELECT id, name, filename, length(content) AS characters, is_active, for_job, updated_at FROM resumes WHERE for_job = $1 AND user_id = $2 ORDER BY updated_at DESC LIMIT 1",
        [jobId, userId],
      );
      if (!rows[0]) return null;
      const { content: _c, ...summary } = fromRow(rows[0]);
      return summary;
    },

    async update(id, name, content) {
      const { rows } = await pool.query(
        "UPDATE resumes SET name = $2, content = $3, updated_at = now() WHERE id = $1 AND user_id = $4 RETURNING *",
        [id, name, content, userId],
      );
      return rows[0] ? fromRow(rows[0]) : null;
    },

    async remove(id) {
      const { rows } = await pool.query("DELETE FROM resumes WHERE id = $1 AND user_id = $2 RETURNING *", [id, userId]);
      return rows[0] ? fromRow(rows[0]) : null;
    },

    async activate(id) {
      // Two statements that must both happen or neither: a TRANSACTION.
      // Without it, a crash between them could leave zero active resumes.
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("UPDATE resumes SET is_active = false WHERE is_active AND user_id = $1", [userId]);
        const { rows } = await client.query(
          "UPDATE resumes SET is_active = true, updated_at = now() WHERE id = $1 AND user_id = $2 RETURNING *",
          [id, userId],
        );
        if (!rows[0]) {
          await client.query("ROLLBACK"); // no such id: undo the first UPDATE too
          return null;
        }
        await client.query("COMMIT");
        return fromRow(rows[0]);
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release(); // give the connection back to the pool
      }
    },
  };
}
