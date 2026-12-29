// Where the last job collection is kept between restarts.
//   pgJobStore   -> Postgres (the server, local and hosted)
//   fileJobStore -> server/.cache/collected.json (fallback when the database is down; used by scripts)
import type pg from "pg";
import { loadCollected, saveCollected, type Collected } from "./jobCache.js";
import type { Job } from "./models.js";

export interface JobStore {
  load(): Promise<Collected | null>;
  save(c: Collected): Promise<void>;       // also marks the attempt finished
  // A collection is starting / ended without saving. unfinishedAttempt: when the last one started,
  // if it never finished (the server died during it), else null.
  startAttempt?(): Promise<void>;
  endAttempt?(): Promise<void>;
  unfinishedAttempt?(): Promise<Date | null>;
}

const CHUNK = 1000; // rows per INSERT

export function pgJobStore(pool: pg.Pool): JobStore {
  return {
    async load() {
      const run = await pool.query("SELECT * FROM collection_runs WHERE id = 1");
      if (!run.rows[0]) return null;
      const { rows } = await pool.query("SELECT * FROM collected_jobs");
      const jobs: Job[] = rows.map((r) => ({
        source: r.source, externalId: r.external_id, company: r.company, title: r.title, location: r.location,
        remote: r.remote, url: r.url, description: r.description, postedAt: r.posted_at ? new Date(r.posted_at) : null,
      }));
      const meta = run.rows[0];
      return { jobs, errors: meta.errors ?? [], companies: meta.companies, searches: meta.searches, at: new Date(meta.collected_at).getTime() };
    },

    async save(c) {
      // All or nothing: readers never see half a collection.
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("DELETE FROM collected_jobs");
        // Drop duplicates (same posting listed twice), which would break the primary key.
        const unique = [...new Map(c.jobs.map((j) => [`${j.source}:${j.externalId}`, j])).values()];
        for (let i = 0; i < unique.length; i += CHUNK) {
          const part = unique.slice(i, i + CHUNK);
          // unnest() turns parallel arrays into rows: one INSERT for 1,000 jobs instead of 1,000 INSERTs.
          await client.query(
            `INSERT INTO collected_jobs (source, external_id, company, title, location, remote, url, description, posted_at)
             SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::bool[], $7::text[], $8::text[], $9::timestamptz[])`,
            [
              part.map((j) => j.source), part.map((j) => j.externalId), part.map((j) => j.company), part.map((j) => j.title),
              part.map((j) => j.location ?? ""), part.map((j) => !!j.remote), part.map((j) => j.url), part.map((j) => j.description ?? ""),
              part.map((j) => j.postedAt ?? null),
            ],
          );
        }
        await client.query(
          `INSERT INTO collection_runs (id, collected_at, companies, searches, errors, attempt_started_at) VALUES (1, $1, $2, $3, $4, NULL)
           ON CONFLICT (id) DO UPDATE SET collected_at = EXCLUDED.collected_at, companies = EXCLUDED.companies,
             searches = EXCLUDED.searches, errors = EXCLUDED.errors, attempt_started_at = NULL`,
          [new Date(c.at), c.companies, c.searches, JSON.stringify(c.errors.slice(0, 200))],
        );
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

// Added to pgJobStore: the "collection in progress" marker lives in the one collection_runs row.
export function withAttempts(pool: pg.Pool, store: JobStore): JobStore {
  return {
    ...store,
    async startAttempt() {
      await pool.query("UPDATE collection_runs SET attempt_started_at = now() WHERE id = 1");
    },
    async endAttempt() {
      await pool.query("UPDATE collection_runs SET attempt_started_at = NULL WHERE id = 1");
    },
    async unfinishedAttempt() {
      const { rows } = await pool.query("SELECT attempt_started_at FROM collection_runs WHERE id = 1");
      return rows[0]?.attempt_started_at ? new Date(rows[0].attempt_started_at) : null;
    },
  };
}

export function fileJobStore(): JobStore {
  return { load: () => loadCollected(Number.MAX_SAFE_INTEGER), save: saveCollected };
}

// Database first; if it fails, the disk file (so a database hiccup never loses the jobs).
export function layeredJobStore(primary: JobStore, backup: JobStore = fileJobStore()): JobStore {
  return {
    async load() {
      try {
        const fromDb = await primary.load();
        if (fromDb) return fromDb;
      } catch (err) {
        console.warn(`Couldn't load jobs from the database: ${(err as Error).message}`);
      }
      return backup.load();
    },
    // The disk copy is written only when the database save fails. Writing it every time turned all
    // ~13,000 jobs into one 100+ MB string at the end of each collection, enough to crash a 512 MB server.
    async save(c) {
      try {
        await primary.save(c);
      } catch (err) {
        console.warn(`Couldn't save jobs to the database: ${(err as Error).message}`);
        await backup.save(c).catch(() => {});
      }
    },
    startAttempt: primary.startAttempt?.bind(primary),
    endAttempt: primary.endAttempt?.bind(primary),
    unfinishedAttempt: primary.unfinishedAttempt?.bind(primary),
  };
}
