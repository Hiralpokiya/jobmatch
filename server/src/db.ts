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
