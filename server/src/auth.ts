// Accounts and sign-in: password hashing, sessions (cookies), and the user store.
//
// How a sign-in works:
//   1. POST /api/auth/login with email + password.
//   2. We hash the password with the salt saved for that user and compare (in constant time).
//   3. If it matches, we make a random 32-byte token, save its SHA-256 hash in `sessions`,
//      and send the token to the browser in an HttpOnly cookie (page JavaScript can't read it).
//   4. Every later request sends the cookie; we hash it and look up the session -> the user.
import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type pg from "pg";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export interface User {
  id: number;
  email: string;
  name: string;
  hasPassword: boolean;
  hasGoogle: boolean;
}

export const SESSION_COOKIE = "jm_session";
export const SESSION_DAYS = 30;

// ---- passwords ----

// scrypt is a password hash built into Node: slow on purpose and uses memory, so guessing
// millions of passwords is expensive. A random salt per user means equal passwords get different hashes.
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [kind, saltB64, hashB64] = stored.split("$");
  if (kind !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length);
  // timingSafeEqual takes the same time whether the first or last byte differs, so timing leaks nothing.
  return timingSafeEqual(actual, expected);
}

// ---- input checks ----

export function cleanEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  // Simple shape check; the real proof an address works would be a confirmation email.
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export function passwordProblem(value: unknown): string | null {
  if (typeof value !== "string" || value.length < 8) return "Password must be at least 8 characters.";
  if (value.length > 200) return "Password is too long (max 200 characters).";
  return null;
}

// ---- session tokens ----

export const newToken = () => randomBytes(32).toString("base64url");
// The database only ever sees this hash of the token.
export const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");

// Reads one cookie from the Cookie header ("a=1; jm_session=xyz").
export function readCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

// HttpOnly: page JavaScript can't read it (protects against XSS stealing it).
// SameSite=Lax: other sites can't make your browser send it with their form posts (CSRF).
// Secure: only over HTTPS (skipped on http://localhost, where browsers would drop it).
export function sessionCookie(token: string, secure: boolean, maxAgeSeconds = SESSION_DAYS * 24 * 3600): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? "; Secure" : ""}`;
}
export const clearedCookie = (secure: boolean) => sessionCookie("", secure, 0);

// ---- storage ----

export interface NewUser {
  email: string;
  name: string;
  passwordHash?: string | null;
  googleSub?: string | null;
}

export interface UserStore {
  byEmail(email: string): Promise<(User & { passwordHash: string | null }) | null>;
  byGoogle(sub: string): Promise<User | null>;
  create(user: NewUser): Promise<User>;        // throws DuplicateEmailError if the email is taken
  linkGoogle(userId: number, sub: string): Promise<void>;
  createSession(userId: number, days?: number): Promise<string>; // returns the raw token (only time we see it)
  userForToken(token: string): Promise<User | null>;
  deleteSession(token: string): Promise<void>;
  deleteUser(id: number): Promise<void>;       // the account and everything in it (ON DELETE CASCADE)
}

export class DuplicateEmailError extends Error {}

function fromRow(r: Record<string, any>): User {
  return { id: Number(r.id), email: r.email, name: r.name, hasPassword: !!r.password_hash, hasGoogle: !!r.google_sub };
}

export function pgUserStore(pool: pg.Pool): UserStore {
  return {
    async byEmail(email) {
      const { rows } = await pool.query("SELECT * FROM users WHERE email = $1", [email]);
      return rows[0] ? { ...fromRow(rows[0]), passwordHash: rows[0].password_hash } : null;
    },
    async byGoogle(sub) {
      const { rows } = await pool.query("SELECT * FROM users WHERE google_sub = $1", [sub]);
      return rows[0] ? fromRow(rows[0]) : null;
    },
    async create(u) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const { rows } = await client.query(
          "INSERT INTO users (email, name, password_hash, google_sub) VALUES ($1, $2, $3, $4) RETURNING *",
          [u.email, u.name, u.passwordHash ?? null, u.googleSub ?? null],
        );
        const user = fromRow(rows[0]);
        // The very first account inherits everything made before accounts existed (your existing data).
        const { rows: count } = await client.query("SELECT count(*)::int AS n FROM users");
        if (count[0].n === 1) {
          for (const table of ["applications", "resumes", "connections"]) {
            await client.query(`UPDATE ${table} SET user_id = $1 WHERE user_id IS NULL`, [user.id]);
          }
          await client.query(
            `INSERT INTO user_profiles (user_id, data) SELECT $1, data FROM profile WHERE id = 1
             ON CONFLICT (user_id) DO NOTHING`,
            [user.id],
          );
        }
        await client.query("COMMIT");
        return user;
      } catch (err) {
        await client.query("ROLLBACK");
        if ((err as { code?: string }).code === "23505") throw new DuplicateEmailError("An account with this email already exists. Sign in instead.");
        throw err;
      } finally {
        client.release();
      }
    },
    async linkGoogle(userId, sub) {
      await pool.query("UPDATE users SET google_sub = $2 WHERE id = $1", [userId, sub]);
    },
    async createSession(userId, days = SESSION_DAYS) {
      const token = newToken();
      await pool.query(
        "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))",
        [tokenHash(token), userId, days],
      );
      // Tidy up: expired sessions are useless, so drop them now and then.
      await pool.query("DELETE FROM sessions WHERE expires_at < now()");
      return token;
    },
    async userForToken(token) {
      const { rows } = await pool.query(
        "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()",
        [tokenHash(token)],
      );
      return rows[0] ? fromRow(rows[0]) : null;
    },
    async deleteSession(token) {
      await pool.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash(token)]);
    },
    async deleteUser(id) {
      // Every table that holds your data references users(id) ON DELETE CASCADE, so this one
      // statement also deletes sessions, resumes, applications, profile, connections, Gmail access and emails.
      await pool.query("DELETE FROM users WHERE id = $1", [id]);
    },
  };
}

// ---- slowing down password guessing ----

// At most `max` failed sign-ins per email + IP in `windowMs`. Kept in memory: fine for one server.
export function failureLimiter(max = 10, windowMs = 15 * 60 * 1000, now = () => Date.now()) {
  const failures = new Map<string, { count: number; resetAt: number }>();
  return {
    blocked(key: string): boolean {
      const f = failures.get(key);
      if (f && f.resetAt < now()) failures.delete(key);
      return (failures.get(key)?.count ?? 0) >= max;
    },
    fail(key: string) {
      const f = failures.get(key);
      if (!f || f.resetAt < now()) failures.set(key, { count: 1, resetAt: now() + windowMs });
      else f.count++;
    },
    reset(key: string) {
      failures.delete(key);
    },
  };
}
