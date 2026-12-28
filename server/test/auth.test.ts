import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import {
  cleanEmail, DuplicateEmailError, failureLimiter, hashPassword, newToken, readCookie, tokenHash, verifyPassword,
  type User, type UserStore,
} from "../src/auth.js";
import type { Application, ApplicationsStore } from "../src/applications.js";
import { memoryAiUsage, memoryResumes } from "./helpers.js";
import { authRouter } from "../src/authRoutes.js";
import { redirectUriFrom } from "../src/google.js";
import express from "express";

// In-memory users + sessions with the same rules as the Postgres tables.
function memoryUsers(): UserStore & { sessions: Map<string, number> } {
  const rows: (User & { passwordHash: string | null; googleSub: string | null })[] = [];
  const sessions = new Map<string, number>(); // token hash -> user id
  const pub = ({ passwordHash: _p, googleSub: _g, ...u }: (typeof rows)[number]): User => u;
  return {
    sessions,
    async byEmail(email) { const r = rows.find((u) => u.email === email); return r ? { ...pub(r), passwordHash: r.passwordHash } : null; },
    async byGoogle(sub) { const r = rows.find((u) => u.googleSub === sub); return r ? pub(r) : null; },
    async create(u) {
      if (rows.some((r) => r.email === u.email)) throw new DuplicateEmailError("An account with this email already exists. Sign in instead.");
      const row = { id: rows.length + 1, email: u.email, name: u.name, passwordHash: u.passwordHash ?? null, googleSub: u.googleSub ?? null, hasPassword: !!u.passwordHash, hasGoogle: !!u.googleSub };
      rows.push(row);
      return pub(row);
    },
    async linkGoogle(id, sub) { const r = rows.find((u) => u.id === id)!; r.googleSub = sub; r.hasGoogle = true; },
    async createSession(userId) { const t = newToken(); sessions.set(tokenHash(t), userId); return t; },
    async userForToken(token) { const id = sessions.get(tokenHash(token)); const r = rows.find((u) => u.id === id); return r ? pub(r) : null; },
    async deleteSession(token) { sessions.delete(tokenHash(token)); },
    async deleteUser(id) { const i = rows.findIndex((u) => u.id === id); if (i >= 0) rows.splice(i, 1); for (const [k, v] of sessions) if (v === id) sessions.delete(k); },
  };
}

// Applications kept per user id, like the user_id column.
function memoryApplicationsByUser() {
  const byUser = new Map<number, Application[]>();
  return (userId: number): ApplicationsStore => {
    const rows = byUser.get(userId) ?? [];
    byUser.set(userId, rows);
    return {
      async list() { return rows; },
      async create(a) {
        const now = new Date().toISOString();
        const row: Application = { id: rows.length + 1, company: a.company, title: a.title, url: a.url, source: null, externalId: null, status: "saved", referralContact: null, notes: null, appliedAt: null, createdAt: now, updatedAt: now, resume: null };
        rows.push(row);
        return row;
      },
      async updateStatus() { return null; },
      async attachResume() { return null; },
    };
  };
}

const GOOGLE = { clientId: "cid", clientSecret: "secret", redirectUri: "http://localhost:5173/api/auth/google/callback" };

function setup(opts: { googleProfile?: Record<string, unknown>; aiPerDay?: number } = {}) {
  const users = memoryUsers();
  const resumes = memoryResumes();
  void resumes.create("Main", null, "x".repeat(300));
  const fakeGoogle = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "at" }));
    if (url.includes("userinfo")) return new Response(JSON.stringify(opts.googleProfile ?? {}));
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const app = createApp({
    users,
    applications: memoryApplicationsByUser(),
    resumes: () => resumes,
    aiUsage: memoryAiUsage(),
    aiLimits: { perDay: opts.aiPerDay ?? 5, unlimited: new Set(["boss@example.com"]) },
    google: GOOGLE,
    fetchFn: fakeGoogle,
    chat: () => async () => JSON.stringify({ answers: [{ question: "Why us?", answer: "Because I build payments APIs." }] }),
  });
  return { app, users };
}

// Calls the app like a browser: remembers cookies between requests.
function browser(app: ReturnType<typeof createApp>) {
  const jar = new Map<string, string>();
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, {
        method,
        redirect: "manual",
        headers: {
          ...(body ? { "Content-Type": "application/json" } : {}),
          ...(jar.size ? { Cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") } : {}),
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      for (const c of res.headers.getSetCookie()) {
        const [pair, ...attrs] = c.split(";");
        const [k, v] = pair.split("=");
        if (attrs.some((a) => a.trim() === "Max-Age=0")) jar.delete(k); else jar.set(k, v);
      }
      const text = await res.text();
      let json: any = null;
      try { json = JSON.parse(text); } catch { /* redirects have no JSON */ }
      return { status: res.status, body: json, location: res.headers.get("location"), setCookie: res.headers.getSetCookie() };
    } finally {
      server.close();
    }
  };
}

const ADA = { name: "Ada", email: "Ada@Example.com", password: "correct horse 1" };

describe("passwords", () => {
  it("hashes with a random salt and verifies", async () => {
    const a = await hashPassword("secret-pass");
    const b = await hashPassword("secret-pass");
    expect(a).not.toBe(b);                       // different salt each time
    expect(a).not.toContain("secret-pass");
    expect(await verifyPassword("secret-pass", a)).toBe(true);
    expect(await verifyPassword("wrong-pass", a)).toBe(false);
    expect(await verifyPassword("x", null)).toBe(false);
  });

  it("cleans emails and reads cookies", () => {
    expect(cleanEmail("  Ada@Example.COM ")).toBe("ada@example.com");
    expect(cleanEmail("not-an-email")).toBeNull();
    expect(readCookie("a=1; jm_session=abc%3D; b=2", "jm_session")).toBe("abc=");
    expect(readCookie(undefined, "jm_session")).toBeNull();
  });

  it("blocks after too many failures, until the window passes", () => {
    let t = 0;
    const limiter = failureLimiter(3, 1000, () => t);
    for (let i = 0; i < 3; i++) limiter.fail("k");
    expect(limiter.blocked("k")).toBe(true);
    t = 2000;
    expect(limiter.blocked("k")).toBe(false);
  });
});

describe("sign up, sign in, sign out", () => {
  it("needs an account for the API, but not for /health or /api/auth/me", async () => {
    const call = browser(setup().app);
    expect((await call("GET", "/api/applications")).status).toBe(401);
    expect((await call("GET", "/health")).status).toBe(200);
    expect((await call("GET", "/api/auth/me")).body).toEqual({ user: null, google: true });
  });

  it("signs up, stays signed in with an HttpOnly cookie, and signs out", async () => {
    const call = browser(setup().app);
    const up = await call("POST", "/api/auth/signup", ADA);
    expect(up.status).toBe(201);
    expect(up.body.user).toMatchObject({ email: "ada@example.com", name: "Ada", hasPassword: true });
    expect(up.setCookie[0]).toMatch(/^jm_session=.+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=\d+/);
    expect((await call("GET", "/api/auth/me")).body.user.email).toBe("ada@example.com");
    expect((await call("GET", "/api/applications")).status).toBe(200);

    await call("POST", "/api/auth/logout");
    expect((await call("GET", "/api/auth/me")).body.user).toBeNull();
    expect((await call("GET", "/api/applications")).status).toBe(401);
  });

  it("rejects bad input and duplicate emails", async () => {
    const call = browser(setup().app);
    expect((await call("POST", "/api/auth/signup", { ...ADA, email: "nope" })).status).toBe(400);
    expect((await call("POST", "/api/auth/signup", { ...ADA, password: "short" })).body.error).toMatch(/8 characters/);
    await call("POST", "/api/auth/signup", ADA);
    expect((await call("POST", "/api/auth/signup", ADA)).status).toBe(409);
  });

  it("signs in with the right password only, with the same error for unknown emails", async () => {
    const { app } = setup();
    await browser(app)("POST", "/api/auth/signup", ADA);
    const call = browser(app);
    const wrong = await call("POST", "/api/auth/login", { email: ADA.email, password: "wrong password" });
    const unknown = await call("POST", "/api/auth/login", { email: "who@example.com", password: "whatever1" });
    expect(wrong.status).toBe(401);
    expect(unknown.body.error).toBe(wrong.body.error); // can't tell which emails have accounts
    const ok = await call("POST", "/api/auth/login", { email: "ada@example.com", password: ADA.password });
    expect(ok.status).toBe(200);
    expect((await call("GET", "/api/applications")).status).toBe(200);
  });

  it("slows down password guessing", async () => {
    const { app } = setup();
    await browser(app)("POST", "/api/auth/signup", ADA);
    const call = browser(app);
    for (let i = 0; i < 10; i++) await call("POST", "/api/auth/login", { email: ADA.email, password: `guess-${i}xx` });
    const blocked = await call("POST", "/api/auth/login", { email: ADA.email, password: ADA.password });
    expect(blocked.status).toBe(429);
  });

  it("accepts the session as a Bearer token (the Chrome extension)", async () => {
    const { app, users } = setup();
    await browser(app)("POST", "/api/auth/signup", ADA);
    const token = await users.createSession(1);
    const call = browser(app);
    expect((await call("GET", "/api/applications", undefined, { Authorization: `Bearer ${token}` })).status).toBe(200);
    expect((await call("GET", "/api/applications", undefined, { Authorization: "Bearer made-up" })).status).toBe(401);
  });
});

describe("each person sees only their own data", () => {
  it("keeps applications separate", async () => {
    const { app } = setup();
    const ada = browser(app);
    const bob = browser(app);
    await ada("POST", "/api/auth/signup", ADA);
    await bob("POST", "/api/auth/signup", { name: "Bob", email: "bob@example.com", password: "another pass 2" });
    await ada("POST", "/api/applications", { company: "Stripe", title: "SWE", url: "https://x/1" });
    expect((await ada("GET", "/api/applications")).body).toHaveLength(1);
    expect((await bob("GET", "/api/applications")).body).toHaveLength(0);
  });
});

describe("Continue with Google", () => {
  const verified = { sub: "g-123", email: "ada@example.com", email_verified: true, name: "Ada L" };

  async function googleSignIn(call: ReturnType<typeof browser>) {
    const start = await call("GET", "/api/auth/google");
    expect(start.status).toBe(302);
    const url = new URL(start.location!);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("client_id")).toBe("cid");
    return call("GET", `/api/auth/google/callback?code=abc&state=${url.searchParams.get("state")}`);
  }

  it("creates an account and signs in", async () => {
    const call = browser(setup({ googleProfile: verified }).app);
    const back = await googleSignIn(call);
    expect(back.location).toBe("/");
    expect((await call("GET", "/api/auth/me")).body.user).toMatchObject({ email: "ada@example.com", hasGoogle: true, hasPassword: false });
  });

  it("links to an existing password account with the same verified email", async () => {
    const { app } = setup({ googleProfile: verified });
    await browser(app)("POST", "/api/auth/signup", ADA);
    const call = browser(app);
    await googleSignIn(call);
    expect((await call("GET", "/api/auth/me")).body.user).toMatchObject({ id: 1, hasGoogle: true, hasPassword: true });
  });

  it("won't link an unverified Google email to an existing account", async () => {
    const { app } = setup({ googleProfile: { ...verified, email_verified: false } });
    await browser(app)("POST", "/api/auth/signup", ADA);
    const call = browser(app);
    const back = await googleSignIn(call);
    expect(back.location).toMatch(/^\/login\?error=/);
    expect((await call("GET", "/api/auth/me")).body.user).toBeNull();
  });

  it("rejects a callback whose state doesn't match (forged sign-in link)", async () => {
    const call = browser(setup({ googleProfile: verified }).app);
    await call("GET", "/api/auth/google");
    const back = await call("GET", "/api/auth/google/callback?code=abc&state=forged");
    expect(back.location).toMatch(/^\/login\?error=/);
    expect((await call("GET", "/api/auth/me")).body.user).toBeNull();
  });
});

describe("daily AI limit", () => {
  it("allows the daily number of AI drafts, then answers 429", async () => {
    const call = browser(setup({ aiPerDay: 2 }).app);
    await call("POST", "/api/auth/signup", ADA);
    const ask = () => call("POST", "/api/answers", { questions: ["Why us?"], company: "Stripe" });
    expect((await ask()).status).toBe(200);
    expect((await ask()).status).toBe(200);
    const third = await ask();
    expect(third.status).toBe(429);
    expect(third.body.error).toMatch(/Daily limit reached: 2/);
  });

  it("doesn't count requests that fail", async () => {
    const call = browser(setup({ aiPerDay: 1 }).app);
    await call("POST", "/api/auth/signup", ADA);
    expect((await call("POST", "/api/answers", { questions: [] })).status).toBe(400); // bad input, not counted
    expect((await call("POST", "/api/answers", { questions: ["Why us?"] })).status).toBe(200);
  });

  it("has no limit for accounts in AI_UNLIMITED_EMAILS", async () => {
    const call = browser(setup({ aiPerDay: 0 }).app);
    await call("POST", "/api/auth/signup", { ...ADA, email: "boss@example.com" });
    expect((await call("POST", "/api/answers", { questions: ["Why us?"] })).status).toBe(200);
  });
});

describe("private test deployment (ALLOWED_EMAILS)", () => {
  function privateApp() {
    const users = memoryUsers();
    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRouter({ users, currentUser: async () => null, google: null, allowed: new Set(["ada@example.com"]) }));
    return app;
  }
  it("lets listed emails sign up and blocks everyone else", async () => {
    const call = browser(privateApp() as unknown as ReturnType<typeof createApp>);
    expect((await call("POST", "/api/auth/signup", { name: "X", email: "stranger@example.com", password: "password-123" })).status).toBe(403);
    expect((await call("POST", "/api/auth/signup", ADA)).status).toBe(201);
    expect((await call("POST", "/api/auth/login", { email: "stranger@example.com", password: "password-123" })).body.error).toMatch(/private/);
  });
});

describe("Google redirect URI", () => {
  const CB = "/api/auth/google/callback";
  it("uses the hosted address automatically, always https", () => {
    expect(redirectUriFrom({ RENDER_EXTERNAL_URL: "https://jobmatch-uw55.onrender.com" })).toBe(`https://jobmatch-uw55.onrender.com${CB}`);
    expect(redirectUriFrom({ PUBLIC_URL: "https://app.example.com/" })).toBe(`https://app.example.com${CB}`);
  });
  it("fixes common mistakes in GOOGLE_REDIRECT_URI", () => {
    expect(redirectUriFrom({ GOOGLE_REDIRECT_URI: ` http://jobmatch-uw55.onrender.com${CB}/ ` })).toBe(`https://jobmatch-uw55.onrender.com${CB}`);
    expect(redirectUriFrom({ GOOGLE_REDIRECT_URI: `http://localhost:5173${CB}` })).toBe(`http://localhost:5173${CB}`);
  });
  it("defaults to the local app", () => {
    expect(redirectUriFrom({})).toBe(`http://localhost:5173${CB}`);
  });
});

describe("delete account", () => {
  it("needs your email typed to confirm, then deletes the account and signs you out", async () => {
    const { app, users } = setup();
    const call = browser(app);
    await call("POST", "/api/auth/signup", ADA);
    expect((await call("DELETE", "/api/account", { email: "wrong@example.com" })).status).toBe(400);
    const del = await call("DELETE", "/api/account", { email: "ADA@example.com " });
    expect(del.body).toEqual({ deleted: true });
    expect((await call("GET", "/api/auth/me")).body.user).toBeNull();
    expect(await users.byEmail("ada@example.com")).toBeNull();
    // the same email can sign up fresh afterwards
    expect((await call("POST", "/api/auth/signup", ADA)).status).toBe(201);
  });
  it("needs to be signed in", async () => {
    expect((await browser(setup().app)("DELETE", "/api/account", { email: "ada@example.com" })).status).toBe(401);
  });
});
