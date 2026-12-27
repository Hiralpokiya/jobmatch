// Creates the Postgres connection pool.
// A pool keeps a few open connections and reuses them, instead of opening a new one per request.
// It's a function (not created at import time) because server.ts loads .env *after* imports run,
// so DATABASE_URL is only available once createApp() is called. The pool doesn't connect until
// the first query, so tests that never touch /api/applications never need a database.
import pg from "pg";

export function createPool() {
  return new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? "postgresql://jobmatch:jobmatch@localhost:55432/jobmatch",
  });
}

// Brings the database up to date: runs every file in jobmatch/db/ in order (schema.sql first, then 002_, 003_, ...).
// Each file only creates what's missing (IF NOT EXISTS), so running them on every start is safe.
import { readdir, readFile } from "node:fs/promises";

export async function migrate(pool: pg.Pool, dir = new URL("../../db/", import.meta.url)): Promise<string[]> {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql"));
  files.sort((a, b) => (a === "schema.sql" ? -1 : b === "schema.sql" ? 1 : a.localeCompare(b)));
  for (const file of files) {
    await pool.query(await readFile(new URL(file, dir), "utf8"));
  }
  return files;
}
