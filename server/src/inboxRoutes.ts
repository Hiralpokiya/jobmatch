// Inbox routes (all need a signed-in user).
//   GET    /api/gmail/connect   -> sends you to Google to allow read-only Gmail access
//   GET    /api/gmail/callback  -> back from Google: saves the (encrypted) access, opens /inbox
//   DELETE /api/gmail           -> disconnect: cancels the access at Google and deletes stored emails
//   GET    /api/inbox           -> { connected, email, lastSyncAt, emails }
//   POST   /api/inbox/sync      -> read new emails now
//   GET    /api/inbox/status    -> { unread, lastSyncAt, latestId } (cheap; the browser asks every minute)
//   POST   /api/inbox/:id/read, POST /api/inbox/read-all
//   POST   /api/inbox/:id/undo  -> put the application back to its status before this email
//   GET    /api/inbox/:id/message -> the full email, fetched from Gmail when you open it (never stored)
import { Router, type Request, type Response } from "express";
import { newToken, readCookie } from "./auth.js";
import type { ApplicationsStore } from "./applications.js";
import { accessTokenFor, gmailAuthUrl, gmailClient, gmailTokensFromCode, GmailError, revokeToken } from "./gmail.js";
import type { GoogleConfig } from "./google.js";
import { syncInbox, syncOnce, type InboxStore } from "./inbox.js";
import type { SecretBox } from "./secretBox.js";
import type { ChatFn } from "./tailor.js";
import type { User } from "./auth.js";

const STATE_COOKIE = "jm_gmail_state";

// Google access tokens last an hour; reuse one for 45 minutes instead of asking Google on every opened email.
const accessTokens = new Map<number, { token: string; until: number }>();

export interface InboxDeps {
  user: User;
  inbox: InboxStore;
  applications: ApplicationsStore;
  google: GoogleConfig | null;
  box: () => Promise<SecretBox>;
  chat: ChatFn | null;
  allowAI: () => Promise<boolean>;
  fetchFn?: typeof fetch;
}

export function inboxRouter(d: InboxDeps) {
  const router = Router();
  const fail = (res: Response, err: unknown) => res.status(err instanceof GmailError ? 400 : 500).json({ error: (err as Error).message });
  const notReady = "Gmail isn't set up yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to jobmatch/.env (same as Google sign-in).";

  router.get("/gmail/connect", (req: Request, res: Response) => {
    if (!d.google) return void res.status(400).json({ error: notReady });
    const state = newToken();
    res.setHeader("Set-Cookie", `${STATE_COOKIE}=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${req.secure ? "; Secure" : ""}`);
    res.redirect(gmailAuthUrl(d.google, state, d.user.email));
  });

  router.get("/gmail/callback", async (req, res) => {
    const back = (q: string) => res.redirect(`/inbox?${q}`);
    if (!d.google) return back(`error=${encodeURIComponent(notReady)}`);
    if (req.query.error) return back(`error=${encodeURIComponent("Gmail wasn't connected (you cancelled or didn't allow access).")}`);
    const code = typeof req.query.code === "string" ? req.query.code : "";
    const state = typeof req.query.state === "string" ? req.query.state : "";
    if (!code || !state || state !== readCookie(req.header("cookie"), STATE_COOKIE)) return back(`error=${encodeURIComponent("Gmail connection expired. Please try again.")}`);
    try {
      const tokens = await gmailTokensFromCode(d.google, code, d.fetchFn);
      await d.inbox.saveAccount(tokens.email, (await d.box()).seal(tokens.refreshToken));
      res.setHeader("Set-Cookie", `${STATE_COOKIE}=; Path=/; Max-Age=0`);
      back("connected=1");
    } catch (err) {
      back(`error=${encodeURIComponent((err as Error).message)}`);
    }
  });

  router.delete("/gmail", async (_req, res) => {
    try {
      const account = await d.inbox.account();
      if (account) {
        const token = await d.box().then((b) => b.open(account.sealedToken)).catch(() => null);
        if (token) await revokeToken(token, d.fetchFn);
      }
      await d.inbox.deleteAccount();
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get("/inbox", async (_req, res) => {
    try {
      const account = await d.inbox.account();
      res.json({
        googleReady: !!d.google,
        connected: !!account,
        email: account?.email ?? null,
        lastSyncAt: account?.lastSyncAt ?? null,
        emails: account ? await d.inbox.list() : [],
      });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get("/inbox/status", async (_req, res) => {
    try {
      res.json(await d.inbox.status());
    } catch (err) {
      fail(res, err);
    }
  });

  router.post("/inbox/sync", async (_req, res) => {
    if (!d.google) return void res.status(400).json({ error: notReady });
    try {
      const google = d.google;
      const result = await syncOnce(d.user.id, async () => syncInbox({ inbox: d.inbox, applications: d.applications, google, box: await d.box(), chat: d.chat, allowAI: d.allowAI, fetchFn: d.fetchFn }));
      if (!result) return void res.status(409).json({ error: "Already checking your email." });
      res.json(result);
    } catch (err) {
      fail(res, err);
    }
  });

  router.post("/inbox/read-all", async (_req, res) => {
    try {
      await d.inbox.markAllRead();
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  const idOf = (req: Request) => {
    const id = Number(req.params.id);
    return Number.isInteger(id) && id > 0 ? id : null;
  };

  router.post("/inbox/:id/read", async (req, res) => {
    const id = idOf(req);
    if (!id) return void res.status(400).json({ error: "invalid id" });
    try {
      await d.inbox.markRead(id);
      res.json({ ok: true });
    } catch (err) {
      fail(res, err);
    }
  });

  router.get("/inbox/:id/message", async (req, res) => {
    const id = idOf(req);
    if (!id) return void res.status(400).json({ error: "invalid id" });
    if (!d.google) return void res.status(400).json({ error: notReady });
    try {
      const email = await d.inbox.get(id); // only your own emails (user_id is in the query)
      const account = email ? await d.inbox.account() : null;
      if (!email || !account) return void res.status(404).json({ error: "Email not found." });
      let cached = accessTokens.get(d.user.id);
      if (!cached || cached.until < Date.now()) {
        cached = { token: await accessTokenFor(d.google, (await d.box()).open(account.sealedToken), d.fetchFn), until: Date.now() + 45 * 60_000 };
        accessTokens.set(d.user.id, cached);
      }
      const message = await gmailClient(cached.token, d.fetchFn).full(email.gmailId);
      await d.inbox.markRead(id);
      res.setHeader("Cache-Control", "no-store"); // not kept by the browser either
      res.json({ ...message, gmailLink: `https://mail.google.com/mail/?authuser=${encodeURIComponent(account.email)}#all/${email.threadId}` });
    } catch (err) {
      if (err instanceof GmailError && /404/.test(err.message)) return void res.status(404).json({ error: "This email was deleted in Gmail." });
      fail(res, err);
    }
  });

  router.post("/inbox/:id/undo", async (req, res) => {
    const id = idOf(req);
    if (!id) return void res.status(400).json({ error: "invalid id" });
    try {
      const email = await d.inbox.get(id);
      if (!email?.statusChange || !email.application) return void res.status(404).json({ error: "Nothing to undo." });
      const restored = await d.applications.updateStatus(email.application.id, email.statusChange.from);
      await d.inbox.clearChange(id);
      res.json({ application: restored });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
}
