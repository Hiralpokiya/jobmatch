// Inbox routes (all need a signed-in user).
//   GET    /api/gmail/connect   -> sends you to Google to allow read-only Gmail access
//   GET    /api/gmail/callback  -> back from Google: saves the (encrypted) access, opens /inbox
//   DELETE /api/gmail           -> disconnect: cancels the access at Google and deletes stored emails
//   GET    /api/inbox           -> { connected, email, lastSyncAt, emails }
//   POST   /api/inbox/sync      -> read new emails now
//   POST   /api/inbox/:id/read, POST /api/inbox/read-all
//   POST   /api/inbox/:id/undo  -> put the application back to its status before this email
import { Router, type Request, type Response } from "express";
import { newToken, readCookie } from "./auth.js";
import type { ApplicationsStore } from "./applications.js";
import { gmailAuthUrl, gmailTokensFromCode, GmailError, revokeToken } from "./gmail.js";
import type { GoogleConfig } from "./google.js";
import { syncInbox, type InboxStore } from "./inbox.js";
import type { SecretBox } from "./secretBox.js";
import type { ChatFn } from "./tailor.js";
import type { User } from "./auth.js";

const STATE_COOKIE = "jm_gmail_state";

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

const syncing = new Set<number>(); // one sync at a time per person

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

  router.post("/inbox/sync", async (_req, res) => {
    if (!d.google) return void res.status(400).json({ error: notReady });
    if (syncing.has(d.user.id)) return void res.status(409).json({ error: "Already checking your email." });
    syncing.add(d.user.id);
    try {
      res.json(await syncInbox({ inbox: d.inbox, applications: d.applications, google: d.google, box: await d.box(), chat: d.chat, allowAI: d.allowAI, fetchFn: d.fetchFn }));
    } catch (err) {
      fail(res, err);
    } finally {
      syncing.delete(d.user.id);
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
