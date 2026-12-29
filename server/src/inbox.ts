// The Inbox: job emails from your Gmail, sorted into tabs, linked to your applications.
// sync() reads new emails, sorts them (rules first, AI only when unsure), and moves the matching
// application's status (e.g. Applied -> Rejected), remembering the old status so you can undo it.
import type pg from "pg";
import type { ApplicationsStore, Status } from "./applications.js";
import { htmlToReadableText } from "./text.js";
import { CATEGORIES, bodyCategory, classifyByRules, looksJobRelated, matchApplication, statusAfterEmail, type Category, type EmailHead } from "./emailRules.js";
import { accessTokenFor, gmailClient, GmailError, type GmailMessage } from "./gmail.js";
import type { GoogleConfig } from "./google.js";
import type { ChatFn } from "./tailor.js";
import type { SecretBox } from "./secretBox.js";
import { mapLimit } from "./limit.js";

export interface InboxEmail {
  id: number;
  gmailId: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  category: Category | "ignored";
  sortedBy: "rule" | "ai" | "none";
  application: { id: number; company: string; title: string; status: Status } | null;
  statusChange: { from: Status; to: Status } | null; // what JobMatch changed because of this email
  isRead: boolean;
}

export type NewEmail = Omit<InboxEmail, "id" | "application" | "isRead" | "receivedAt"> & { receivedAt: Date; applicationId: number | null };

export interface GmailAccount {
  email: string;
  sealedToken: string;
  lastSyncAt: string | null;
}

export interface InboxStatus {
  unread: number;          // unread job emails
  lastSyncAt: string | null;
  latestId: number | null; // newest email's id: changes when new mail arrives
}

export interface InboxStore {
  account(): Promise<GmailAccount | null>;
  status(): Promise<InboxStatus>;
  saveAccount(email: string, sealedToken: string): Promise<void>;
  deleteAccount(): Promise<void>;                 // also deletes the stored emails
  markSynced(): Promise<void>;
  knownIds(gmailIds: string[]): Promise<Set<string>>;
  insert(emails: NewEmail[]): Promise<void>;
  list(): Promise<InboxEmail[]>;                  // newest first, without "ignored"
  get(id: number): Promise<InboxEmail | null>;
  markRead(id: number): Promise<void>;
  markAllRead(): Promise<void>;
  clearChange(id: number): Promise<void>;         // after Undo
  hide(ids: number[]): Promise<void>;             // mark as not job-related (kept so it isn't fetched again)
  toRecheck(limit: number): Promise<InboxEmail[]>; // "applied" emails whose full text hasn't been checked yet
  markBodyChecked(ids: number[]): Promise<void>;
  recategorize(id: number, category: Category, applicationId: number | null, change: InboxEmail["statusChange"]): Promise<void>;
}

function fromRow(r: Record<string, any>): InboxEmail {
  return {
    id: Number(r.id), gmailId: r.gmail_id, threadId: r.thread_id, fromName: r.from_name, fromEmail: r.from_email,
    subject: r.subject, snippet: r.snippet, receivedAt: new Date(r.received_at).toISOString(),
    category: r.category, sortedBy: r.sorted_by,
    application: r.application_id && r.app_company ? { id: Number(r.application_id), company: r.app_company, title: r.app_title, status: r.app_status } : null,
    statusChange: r.status_from && r.status_to ? { from: r.status_from, to: r.status_to } : null,
    isRead: r.is_read,
  };
}

// Every query is limited to one person's rows (user_id), like the other stores.
export function pgInboxStore(pool: pg.Pool, userId: number): InboxStore {
  const SELECT = `SELECT e.*, a.company AS app_company, a.title AS app_title, a.status AS app_status
                    FROM emails e LEFT JOIN applications a ON a.id = e.application_id`;
  return {
    async account() {
      const { rows } = await pool.query("SELECT * FROM gmail_accounts WHERE user_id = $1", [userId]);
      return rows[0] ? { email: rows[0].email, sealedToken: rows[0].refresh_token, lastSyncAt: rows[0].last_sync_at ? new Date(rows[0].last_sync_at).toISOString() : null } : null;
    },
    async status() {
      // One small query (the browser asks every minute): no email rows are sent.
      const { rows } = await pool.query(
        `SELECT g.last_sync_at,
                (SELECT count(*)::int FROM emails e WHERE e.user_id = $1 AND NOT e.is_read AND e.category <> 'ignored'
                   AND NOT (e.category = 'other' AND e.sorted_by = 'none')) AS unread,
                (SELECT max(id) FROM emails e WHERE e.user_id = $1 AND e.category <> 'ignored') AS latest
           FROM gmail_accounts g WHERE g.user_id = $1`,
        [userId],
      );
      const r = rows[0];
      return { unread: r?.unread ?? 0, lastSyncAt: r?.last_sync_at ? new Date(r.last_sync_at).toISOString() : null, latestId: r?.latest ? Number(r.latest) : null };
    },
    async saveAccount(email, sealedToken) {
      await pool.query(
        `INSERT INTO gmail_accounts (user_id, email, refresh_token) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, refresh_token = EXCLUDED.refresh_token, connected_at = now()`,
        [userId, email, sealedToken],
      );
    },
    async deleteAccount() {
      await pool.query("DELETE FROM emails WHERE user_id = $1", [userId]);
      await pool.query("DELETE FROM gmail_accounts WHERE user_id = $1", [userId]);
    },
    async markSynced() {
      await pool.query("UPDATE gmail_accounts SET last_sync_at = now() WHERE user_id = $1", [userId]);
    },
    async knownIds(ids) {
      if (!ids.length) return new Set();
      const { rows } = await pool.query("SELECT gmail_id FROM emails WHERE user_id = $1 AND gmail_id = ANY($2)", [userId, ids]);
      return new Set(rows.map((r) => r.gmail_id));
    },
    async insert(emails) {
      for (const e of emails) {
        await pool.query(
          `INSERT INTO emails (user_id, gmail_id, thread_id, from_name, from_email, subject, snippet, received_at, category, sorted_by, application_id, status_from, status_to)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (user_id, gmail_id) DO NOTHING`,
          [userId, e.gmailId, e.threadId, e.fromName, e.fromEmail, e.subject, e.snippet, e.receivedAt, e.category, e.sortedBy, e.applicationId, e.statusChange?.from ?? null, e.statusChange?.to ?? null],
        );
      }
    },
    async list() {
      const { rows } = await pool.query(`${SELECT} WHERE e.user_id = $1 AND e.category <> 'ignored'
          AND NOT (e.category = 'other' AND e.sorted_by = 'none')  -- unsure emails saved before this rule
        ORDER BY e.received_at DESC LIMIT 500`, [userId]);
      return rows.map(fromRow);
    },
    async get(id) {
      const { rows } = await pool.query(`${SELECT} WHERE e.user_id = $1 AND e.id = $2`, [userId, id]);
      return rows[0] ? fromRow(rows[0]) : null;
    },
    async markRead(id) {
      await pool.query("UPDATE emails SET is_read = true WHERE user_id = $1 AND id = $2", [userId, id]);
    },
    async markAllRead() {
      await pool.query("UPDATE emails SET is_read = true WHERE user_id = $1 AND NOT is_read", [userId]);
    },
    async toRecheck(limit) {
      const { rows } = await pool.query(`${SELECT} WHERE e.user_id = $1 AND e.category = 'applied' AND NOT e.body_checked
          AND e.received_at > now() - interval '60 days' ORDER BY e.received_at LIMIT $2`, [userId, limit]);
      return rows.map(fromRow);
    },
    async markBodyChecked(ids) {
      if (ids.length) await pool.query("UPDATE emails SET body_checked = true WHERE user_id = $1 AND id = ANY($2)", [userId, ids]);
    },
    async recategorize(id, category, applicationId, change) {
      await pool.query(
        `UPDATE emails SET category = $3, application_id = COALESCE($4, application_id), is_read = false,
           status_from = CASE WHEN $5::text IS NULL THEN status_from ELSE $5 END,
           status_to   = CASE WHEN $6::text IS NULL THEN status_to   ELSE $6 END
         WHERE user_id = $1 AND id = $2`,
        [userId, id, category, applicationId, change?.from ?? null, change?.to ?? null],
      );
    },
    async hide(ids) {
      if (ids.length) await pool.query("UPDATE emails SET category = 'ignored' WHERE user_id = $1 AND id = ANY($2)", [userId, ids]);
    },
    async clearChange(id) {
      await pool.query("UPDATE emails SET status_from = NULL, status_to = NULL WHERE user_id = $1 AND id = $2", [userId, id]);
    },
  };
}

// ---- AI for the emails the rules weren't sure about ----

const AI_LABELS = [...CATEGORIES.filter((c) => c !== "other"), "other_job", "not_job"] as const;

export async function classifyWithAI(emails: EmailHead[], chat: ChatFn): Promise<(Category | "ignored")[]> {
  const system = `You sort a job seeker's emails. For each email reply with exactly one label:
${AI_LABELS.join(", ")}.
interview = interview invite or scheduling; recruiter = a recruiter reaching out; assessment = coding test / take-home;
offer; rejection; reminder = finish an application; applied = application received confirmation;
verification = codes or confirm-your-email; job_alert = job recommendations or newsletters;
other_job = job-related but none of these; not_job = not about a job search.
Reply only with JSON: {"labels": ["...", ...]} in the same order as the emails.`;
  const user = emails.map((e, i) => `${i + 1}. From: ${e.fromName} <${e.fromEmail}>\nSubject: ${e.subject}\nPreview: ${e.snippet}`).join("\n\n");
  const raw = await chat(system, user);
  let labels: unknown;
  try {
    labels = (JSON.parse(raw.replace(/^```(json)?|```$/g, "").trim()) as { labels?: unknown }).labels;
  } catch {
    return emails.map(() => "other");
  }
  return emails.map((_, i) => {
    const l = Array.isArray(labels) ? labels[i] : null;
    if (l === "not_job") return "ignored";
    if (l === "other_job") return "other";
    return (CATEGORIES as readonly string[]).includes(l as string) ? (l as Category) : "other";
  });
}

// ---- sync ----

// Everyone with Gmail connected (for the background checker).
export async function connectedUsers(pool: pg.Pool): Promise<{ id: number; email: string }[]> {
  const { rows } = await pool.query("SELECT u.id, u.email FROM gmail_accounts g JOIN users u ON u.id = g.user_id ORDER BY g.last_sync_at NULLS FIRST");
  return rows.map((r) => ({ id: Number(r.id), email: r.email }));
}

// One sync at a time per person, whether it came from the button, opening the Inbox, or the background checker.
const syncing = new Set<number>();
export async function syncOnce<T>(userId: number, run: () => Promise<T>): Promise<T | null> {
  if (syncing.has(userId)) return null;
  syncing.add(userId);
  try {
    return await run();
  } finally {
    syncing.delete(userId);
  }
}

export interface SyncDeps {
  inbox: InboxStore;
  applications: ApplicationsStore;
  google: GoogleConfig;
  box: SecretBox;
  chat: ChatFn | null;
  allowAI: () => Promise<boolean>; // counts one AI use (daily limit); false = limit reached
  fetchFn?: typeof fetch;
}

export interface SyncResult {
  added: number;
  moved: { company: string; title: string; from: Status; to: Status }[];
  sortedByAI: number;
  hidden: number; // old non-job emails removed from the Inbox
}

export async function syncInbox(d: SyncDeps): Promise<SyncResult> {
  const account = await d.inbox.account();
  if (!account) throw new GmailError("Connect Gmail first.");
  let access: string;
  try {
    access = await accessTokenFor(d.google, d.box.open(account.sealedToken), d.fetchFn);
  } catch (err) {
    if (err instanceof GmailError && err.revoked) await d.inbox.deleteAccount(); // access removed in Google: forget it
    throw err;
  }
  // Clean-up: emails saved under older, looser rules that don't look job-related get hidden
  // (e.g. "Friendly reminder: 50% off pizzas"). Ones that changed an application are kept.
  const junk = (await d.inbox.list()).filter((e) => !e.statusChange && !looksJobRelated(e));
  await d.inbox.hide(junk.map((e) => e.id));

  const gmail = gmailClient(access, d.fetchFn);
  const ids = await gmail.listIds(100);
  const known = await d.inbox.knownIds(ids);
  const fresh = ids.filter((id) => !known.has(id));
  const messages: GmailMessage[] = await mapLimit(fresh, 5, (id) => gmail.message(id));

  // 1. Sort: rules first; the rest go to AI in one request (one AI use), if allowed.
  //    Emails with no sign of a job search are dropped right away (never shown, never sent to AI).
  const categories: (Category | "ignored" | null)[] = messages.map((m) => classifyByRules(m) ?? (looksJobRelated(m) ? null : "ignored"));
  const sortedBy: InboxEmail["sortedBy"][] = categories.map((c) => (c ? "rule" : "none"));
  const unsure = messages.map((m, i) => ({ m, i })).filter(({ i }) => !categories[i]);
  let sortedByAI = 0;
  if (unsure.length && d.chat && (await d.allowAI())) {
    try {
      const labels = await classifyWithAI(unsure.map(({ m }) => m), d.chat);
      unsure.forEach(({ i }, k) => { categories[i] = labels[k]; sortedBy[i] = "ai"; });
      sortedByAI = unsure.length;
    } catch {
      // AI failed: handled below
    }
  }
  // Still unsure (no AI, daily limit reached, or AI failed): keep it out of the Inbox.
  // Better to miss an unclear email than to show personal mail.
  categories.forEach((c, i) => { if (!c) categories[i] = "ignored"; });

  // 2. Oldest first, so a later rejection wins over an earlier interview invite.
  let apps = await d.applications.list();
  const moved: SyncResult["moved"] = [];
  const rows: NewEmail[] = [];
  const order = messages.map((m, i) => ({ m, i })).sort((a, b) => a.m.receivedAt.getTime() - b.m.receivedAt.getTime());
  for (const { m, i } of order) {
    const category = categories[i] ?? "other";
    const app = category === "ignored" ? null : matchApplication(m, m.receivedAt, apps);
    let statusChange: InboxEmail["statusChange"] = null;
    if (app && category !== "ignored") {
      const before = app.status; // remember it first: this is what Undo puts back
      const next = statusAfterEmail(category, before);
      if (next) {
        const updated = await d.applications.updateStatus(app.id, next);
        if (updated) {
          statusChange = { from: before, to: next };
          moved.push({ company: app.company, title: app.title, ...statusChange });
          apps = apps.map((a) => (a.id === app.id ? updated : a));
        }
      }
    }
    rows.push({
      gmailId: m.id, threadId: m.threadId, fromName: m.fromName, fromEmail: m.fromEmail, subject: m.subject,
      snippet: m.snippet, receivedAt: m.receivedAt, category, sortedBy: sortedBy[i], applicationId: app?.id ?? null, statusChange,
    });
  }
  await d.inbox.insert(rows);

  // 3. "Thank you for applying" emails can be rejections further down ("...another candidate has been
  //    selected"). Read each one's full text once (new ones, and older ones from the last 60 days) and
  //    look for a clear rejection or offer. The text is only checked here, never stored.
  const recheck = await d.inbox.toRecheck(25);
  const texts = await mapLimit(recheck, 3, async (e) => {
    try {
      const full = await gmail.full(e.gmailId);
      return full.text || htmlToReadableText(full.html ?? "");
    } catch {
      return null; // try again next time
    }
  });
  for (let k = 0; k < recheck.length; k++) {
    const e = recheck[k];
    const text = texts[k];
    if (text === null) continue;
    const category = bodyCategory(text);
    if (category) {
      const head = { fromName: e.fromName, fromEmail: e.fromEmail, subject: e.subject, snippet: e.snippet };
      const app = (e.application && apps.find((a) => a.id === e.application!.id)) || matchApplication(head, new Date(e.receivedAt), apps);
      let change: InboxEmail["statusChange"] = null;
      if (app) {
        const before = app.status;
        const next = statusAfterEmail(category, before);
        const updated = next ? await d.applications.updateStatus(app.id, next) : null;
        if (next && updated) {
          change = { from: before, to: next };
          moved.push({ company: app.company, title: app.title, ...change });
          apps = apps.map((a) => (a.id === app.id ? updated : a));
        }
      }
      await d.inbox.recategorize(e.id, category, app?.id ?? null, change);
    }
  }
  await d.inbox.markBodyChecked(recheck.filter((_, k) => texts[k] !== null).map((e) => e.id));

  await d.inbox.markSynced();
  return { added: rows.filter((r) => r.category !== "ignored").length, moved, sortedByAI, hidden: junk.length };
}
