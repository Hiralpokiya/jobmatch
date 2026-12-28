// Sign-up, sign-in and sign-out routes, plus the middleware that works out who is calling.
//   POST /api/auth/signup  { name, email, password }  -> sets the session cookie
//   POST /api/auth/login   { email, password }        -> sets the session cookie
//   POST /api/auth/logout                              -> ends this session
//   GET  /api/auth/me      -> { user, google }  (user is null when signed out; google = is the button available)
//   GET  /api/auth/google  -> redirects to Google;  GET /api/auth/google/callback -> back from Google
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  cleanEmail, clearedCookie, DuplicateEmailError, failureLimiter, hashPassword, newToken, passwordProblem,
  readCookie, SESSION_COOKIE, sessionCookie, verifyPassword, type User, type UserStore,
} from "./auth.js";
import { googleAuthUrl, googleProfileFromCode, type GoogleConfig } from "./google.js";

const STATE_COOKIE = "jm_oauth_state";

// The session token from the cookie (browser) or an "Authorization: Bearer" header (the Chrome extension).
export function tokenFrom(req: Request): string | null {
  const auth = req.header("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim() || null;
  return readCookie(req.header("cookie"), SESSION_COOKIE);
}

// Resolves the signed-in user for a request. Tests replace it with a fixed user.
export type CurrentUser = (req: Request) => Promise<User | null>;
export const sessionUser = (users: UserStore): CurrentUser => async (req) => {
  const token = tokenFrom(req);
  return token ? users.userForToken(token) : null;
};

// Put in front of any route that needs an account. Stores the user in res.locals.user.
export function requireUser(currentUser: CurrentUser) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = await currentUser(req);
      if (!user) return void res.status(401).json({ error: "Please sign in." });
      res.locals.user = user;
      next();
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  };
}

export const userOf = (res: Response): User => res.locals.user as User;

// ALLOWED_EMAILS=a@x.com,b@y.com -> only these people can create an account or sign in
// (for a private test deployment). Empty = anyone can sign up.
export function allowedEmails(env = process.env): Set<string> | null {
  const list = (env.ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return list.length ? new Set(list) : null;
}
const NOT_INVITED = "This JobMatch is private for now. Ask the owner to add your email.";

export interface AuthDeps {
  allowed?: Set<string> | null;
  users: UserStore;
  currentUser: CurrentUser;
  google: GoogleConfig | null;
  fetchFn?: typeof fetch; // tests fake Google
}

export function authRouter({ users, currentUser, google, fetchFn = fetch, allowed = allowedEmails() }: AuthDeps) {
  const invited = (email: string) => !allowed || allowed.has(email);
  const router = Router();
  const limiter = failureLimiter();
  const secure = (req: Request) => req.secure;

  async function startSession(req: Request, res: Response, user: User) {
    const token = await users.createSession(user.id);
    res.setHeader("Set-Cookie", sessionCookie(token, secure(req)));
  }
  const publicUser = ({ id, email, name, hasPassword, hasGoogle }: User) => ({ id, email, name, hasPassword, hasGoogle });

  router.get("/me", async (req, res) => {
    try {
      const user = await currentUser(req);
      res.json({ user: user ? publicUser(user) : null, google: !!google });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/signup", async (req, res) => {
    const email = cleanEmail(req.body?.email);
    const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 100) : "";
    if (!email) return void res.status(400).json({ error: "Enter a valid email address." });
    if (!invited(email)) return void res.status(403).json({ error: NOT_INVITED });
    const problem = passwordProblem(req.body?.password);
    if (problem) return void res.status(400).json({ error: problem });
    try {
      const user = await users.create({ email, name, passwordHash: await hashPassword(req.body.password) });
      await startSession(req, res, user);
      res.status(201).json({ user: publicUser(user) });
    } catch (err) {
      if (err instanceof DuplicateEmailError) return void res.status(409).json({ error: err.message });
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/login", async (req, res) => {
    const email = cleanEmail(req.body?.email);
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const key = `${email}|${req.ip}`;
    if (!email || !password) return void res.status(400).json({ error: "Enter your email and password." });
    if (limiter.blocked(key)) return void res.status(429).json({ error: "Too many tries. Wait 15 minutes and try again." });
    if (!invited(email)) return void res.status(403).json({ error: NOT_INVITED });
    try {
      const found = await users.byEmail(email);
      // Same message whether the email or the password was wrong, so nobody can find out who has an account.
      if (!found || !(await verifyPassword(password, found.passwordHash))) {
        limiter.fail(key);
        const hint = found && !found.passwordHash ? " This account uses Continue with Google." : "";
        return void res.status(401).json({ error: `Wrong email or password.${hint}` });
      }
      limiter.reset(key);
      const { passwordHash: _p, ...user } = found;
      await startSession(req, res, user);
      res.json({ user: publicUser(user) });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  router.post("/logout", async (req, res) => {
    const token = tokenFrom(req);
    try {
      if (token) await users.deleteSession(token);
    } finally {
      res.setHeader("Set-Cookie", clearedCookie(secure(req)));
      res.json({ ok: true });
    }
  });

  // ---- Google ----
  router.get("/google", (req, res) => {
    if (!google) return void res.status(404).json({ error: "Google sign-in isn't set up. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to jobmatch/.env." });
    const state = newToken();
    res.setHeader("Set-Cookie", `${STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure(req) ? "; Secure" : ""}`);
    res.redirect(googleAuthUrl(google, state));
  });

  router.get("/google/callback", async (req, res) => {
    const back = (error?: string) => res.redirect(error ? `/login?error=${encodeURIComponent(error)}` : "/");
    if (!google) return back("Google sign-in isn't set up.");
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!code || !state || state !== readCookie(req.header("cookie"), STATE_COOKIE)) return back("Google sign-in expired. Please try again.");
    try {
      const g = await googleProfileFromCode(google, code, fetchFn);
      if (!invited(g.email)) return back(NOT_INVITED);
      let user = await users.byGoogle(g.sub);
      if (!user) {
        const existing = await users.byEmail(g.email);
        if (existing) {
          // Same email as a password account: only link if Google has verified the address belongs to them.
          if (!g.emailVerified) return back("Your Google email isn't verified, so it can't be linked to your account.");
          await users.linkGoogle(existing.id, g.sub);
          const { passwordHash: _p, ...rest } = existing;
          user = { ...rest, hasGoogle: true };
        } else {
          user = await users.create({ email: g.email, name: g.name, googleSub: g.sub });
        }
      }
      const token = await users.createSession(user.id);
      res.setHeader("Set-Cookie", [sessionCookie(token, secure(req)), `${STATE_COOKIE}=; Path=/; Max-Age=0`]);
      back();
    } catch (err) {
      back((err as Error).message);
    }
  });

  return router;
}
