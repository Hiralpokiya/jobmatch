// The Inbox: job emails from your Gmail (read-only), sorted into tabs.
// The list shows sender, subject, date and Gmail's short preview. Click an email to read it here
// (the full email is fetched from Gmail when you open it, and never stored).
// When an email is about one of your applications, JobMatch moves its status (with an Undo).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { disconnectGmail, fetchInbox, markAllEmailsRead, syncInbox, undoEmailChange } from "../api";
import { companyColor } from "../jobInfo";
import { EmailReader } from "./EmailReader";
import { EMAIL_CATEGORIES, EMAIL_CATEGORY_LABELS, STATUS_LABELS, type EmailCategory, type InboxEmail, type InboxResponse } from "../types";

type Tab = "all" | EmailCategory;
const NEEDS_YOU = new Set<EmailCategory>(["interview", "assessment", "offer", "reminder", "recruiter", "verification"]);
const STALE_MS = 5 * 60 * 1000; // check Gmail again when you open the Inbox after 5 minutes

// "now", "3h", "2d", then a short date (like a mail app).
function ago(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  if (min < 24 * 60) return `${Math.floor(min / 60)}h`;
  if (min < 7 * 24 * 60) return `${Math.floor(min / 1440)}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

interface Props {
  latestId?: number | null;   // from the every-minute status check: when it changes, new mail arrived
  lastSyncAt?: string | null;
  onPrepare?: (applicationId: number) => void; // "Prepare for this interview" -> the prep page on Applications
}

export function InboxPage({ latestId = null, lastSyncAt = null, onPrepare }: Props) {
  const [data, setData] = useState<InboxResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [checking, setChecking] = useState(false);
  const [reading, setReading] = useState<InboxEmail | null>(null); // the email open in the reader
  const autoSynced = useRef(false);

  const reload = useCallback(async () => {
    try {
      setData(await fetchInbox());
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      const r = await syncInbox();
      const moved = r.moved.map((m) => `${m.company} (${m.title}) → ${STATUS_LABELS[m.to]}`);
      const cleaned = r.hidden ? ` Removed ${r.hidden} non-job ${r.hidden === 1 ? "email" : "emails"}.` : "";
      setNote(`${r.added === 0 ? "No new job emails." : `${r.added} new job ${r.added === 1 ? "email" : "emails"}.`}${moved.length ? ` Updated: ${moved.join(", ")}.` : ""}${cleaned}`);
      await reload();
    } catch (err) {
      setError((err as Error).message);
      await reload(); // e.g. access removed in Google -> shows "Connect Gmail" again
    } finally {
      setChecking(false);
    }
  }, [reload]);

  // First load. Google sends you back to /inbox?connected=1 or ?error=...
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("error")) setError(params.get("error"));
    if (params.get("connected")) setNote("Gmail connected. Looking for job emails…");
    if (params.toString()) window.history.replaceState(null, "", "/inbox");
    void reload();
  }, [reload]);

  // New mail found by the background check (or "checked" time moved): refresh the list quietly.
  const seen = useRef<{ latestId: number | null; lastSyncAt: string | null } | null>(null);
  useEffect(() => {
    if (!data?.connected) return;
    const prev = seen.current;
    seen.current = { latestId, lastSyncAt };
    if (prev && (prev.latestId !== latestId || prev.lastSyncAt !== lastSyncAt)) void reload();
  }, [latestId, lastSyncAt, data?.connected, reload]);

  // Check for new email once when the page opens (if the last check is old).
  useEffect(() => {
    if (!data?.connected || autoSynced.current) return;
    autoSynced.current = true;
    if (!data.lastSyncAt || Date.now() - new Date(data.lastSyncAt).getTime() > STALE_MS) void check();
  }, [data, check]);

  const emails = data?.emails ?? [];
  const unread = useMemo(() => {
    const c: Partial<Record<Tab, number>> = { all: 0 };
    for (const e of emails) if (!e.isRead) { c.all = (c.all ?? 0) + 1; c[e.category] = (c[e.category] ?? 0) + 1; }
    return c;
  }, [emails]);

  const q = query.trim().toLowerCase();
  const shown = emails.filter((e) => (tab === "all" || e.category === tab) && (!q || `${e.fromName} ${e.fromEmail} ${e.subject} ${e.snippet}`.toLowerCase().includes(q)));
  const needsYou = tab === "all" && !q ? shown.filter((e) => !e.isRead && NEEDS_YOU.has(e.category)) : [];
  const rest = shown.filter((e) => !needsYou.includes(e));

  // Opens the email here, in the reader (it's marked read when the server fetches it).
  function open(e: InboxEmail) {
    setReading(e);
    if (!e.isRead) setData((d) => d && { ...d, emails: d.emails.map((x) => (x.id === e.id ? { ...x, isRead: true } : x)) });
    window.scrollTo({ top: 0 });
  }

  async function undo(e: InboxEmail) {
    try {
      await undoEmailChange(e.id);
      setNote(`${e.application?.company} is back to ${STATUS_LABELS[e.statusChange!.from]}.`);
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function markAll() {
    setData((d) => d && { ...d, emails: d.emails.map((x) => ({ ...x, isRead: true })) });
    await markAllEmailsRead().catch((err) => setError((err as Error).message));
  }

  async function disconnect() {
    if (!window.confirm("Disconnect Gmail? JobMatch stops reading your email and deletes the job emails it saved. Your applications stay.")) return;
    try {
      await disconnectGmail();
      setNote("Gmail disconnected.");
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!data && !error) return <div className="state">Loading inbox…</div>;

  // ---- not connected ----
  if (!data?.connected) {
    return (
      <div className="tracker inbox">
        <header className="tracker-head"><h1>Inbox</h1></header>
        {error && <div className="error">{error}</div>}
        <section className="connect-card">
          <div className="connect-icon" aria-hidden="true">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
          </div>
          <h2>Bring your job emails here</h2>
          <p className="muted">Connect Gmail and JobMatch sorts recruiter messages, interview invites, assessments, offers and rejections into tabs, and keeps your Applications up to date.</p>
          <ul className="connect-points">
            <li><b>Read-only.</b> JobMatch can never send, change or delete your email.</li>
            <li><b>Only job emails.</b> The list keeps just the sender, subject and a short preview. When you open an email, its full text is loaded from Gmail to show you, and never saved.</li>
            <li><b>Disconnect any time.</b> That cancels the access at Google and deletes what JobMatch saved.</li>
          </ul>
          {import.meta.env.VITE_DEMO === "true" ? (
            <p className="result blocked">The public demo can't connect a real Gmail. Refresh the page to see the sample inbox again.</p>
          ) : data?.googleReady === false ? (
            <p className="result blocked">Gmail needs the Google setup first: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to jobmatch/.env, enable the Gmail API, then restart the server.</p>
          ) : (
            <a className="btn btn-primary connect-btn" href="/api/gmail/connect">Connect Gmail</a>
          )}
        </section>
      </div>
    );
  }

  // ---- reading one email ----
  if (data?.connected && reading) {
    const current = data.emails.find((x) => x.id === reading.id) ?? reading;
    return (
      <div className="tracker inbox">
        <EmailReader
          email={current}
          onBack={() => setReading(null)}
          onUndo={current.statusChange ? () => void undo(current).then(() => setReading((r) => (r ? { ...r, statusChange: null } : r))) : undefined}
        />
      </div>
    );
  }

  // ---- connected ----
  // One email (a plain function, not a component, so React doesn't re-create rows on every render).
  const row = (e: InboxEmail) => (
    <li key={e.id} className={`mail-row${e.isRead ? "" : " unread"}`}>
      <button type="button" className="mail-open" onClick={() => open(e)} aria-label={`${e.isRead ? "" : "Unread. "}${e.fromName}: ${e.subject}`}>
        <span className="mail-avatar" style={{ background: companyColor(e.application?.company ?? e.fromName) }} aria-hidden="true">{(e.application?.company ?? e.fromName).charAt(0).toUpperCase()}</span>
        <span className="mail-body">
          <span className="mail-top">
            <span className="mail-from">{e.fromName}</span>
            <span className="mail-time">{ago(e.receivedAt)}</span>
          </span>
          <span className="mail-subject">{e.subject || "(no subject)"}</span>
          {e.snippet && <span className="mail-snippet">{e.snippet}</span>}
          <span className={`mail-tag tag-${e.category}`}>{EMAIL_CATEGORY_LABELS[e.category]}</span>
        </span>
      </button>
      {e.statusChange && e.application ? (
        <p className="mail-link moved">
          <span>Moved <b>{e.application.company}</b> · {e.application.title} from {STATUS_LABELS[e.statusChange.from]} to <b>{STATUS_LABELS[e.statusChange.to]}</b></span>
          <button type="button" className="link-button" onClick={() => void undo(e)}>Undo</button>
        </p>
      ) : e.application ? (
        <p className="mail-link"><span>About your application: <b>{e.application.company}</b> · {e.application.title}</span></p>
      ) : null}
      {e.application && onPrepare && (e.category === "interview" || e.category === "assessment") && (
        <button type="button" className="btn mail-prep" onClick={() => onPrepare(e.application!.id)}>Prepare for this interview →</button>
      )}
    </li>
  );

  return (
    <div className="tracker inbox">
      <header className="tracker-head">
        <h1>Inbox</h1>
        <label className="tracker-search">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <span className="sr-only">Search mail</span>
          <input type="search" placeholder="Search mail" value={query} onChange={(ev) => setQuery(ev.target.value)} />
        </label>
        <button type="button" className="btn tracker-add" onClick={() => void check()} disabled={checking}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={checking ? "spin" : ""}><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4" /></svg>
          {checking ? "Checking…" : "Check for new email"}
        </button>
      </header>

      <div className="tracker-tabs" role="tablist" aria-label="Filter emails">
        {(["all", ...EMAIL_CATEGORIES] as Tab[]).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
            {t === "all" ? "All" : EMAIL_CATEGORY_LABELS[t]}
            {(unread[t] ?? 0) > 0 && <span className="tab-count good">{unread[t]}</span>}
          </button>
        ))}
      </div>

      <div className="inbox-bar">
        <span className="inbox-account">
          <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>
          {data.email}
          <span className="muted">· {data.lastSyncAt ? `checked ${ago(data.lastSyncAt) === "now" ? "just now" : `${ago(data.lastSyncAt)} ago`}` : "not checked yet"} · checks every few minutes</span>
          <button type="button" className="link-quiet" onClick={() => void disconnect()}>Disconnect</button>
        </span>
        <button type="button" className="link-quiet strong" onClick={() => void markAll()} disabled={!unread.all}>Mark all read</button>
      </div>

      {error && <div className="error">{error}</div>}
      {note && <p className="inbox-note" role="status">{note}</p>}

      {shown.length === 0 ? (
        <p className="tracker-empty">
          {q ? `No emails match “${query.trim()}”.` : checking ? "Looking for job emails…" : tab === "all" ? "No job emails from the last 60 days yet." : `No ${EMAIL_CATEGORY_LABELS[tab as EmailCategory].toLowerCase()} emails.`}
        </p>
      ) : (
        <>
          {needsYou.length > 0 && (
            <>
              <h2 className="inbox-section needs">Needs you</h2>
              <ul className="mail-list">{needsYou.map(row)}</ul>
            </>
          )}
          {rest.length > 0 && (
            <>
              {needsYou.length > 0 && <h2 className="inbox-section">Everything else</h2>}
              <ul className="mail-list">{rest.map(row)}</ul>
            </>
          )}
        </>
      )}
    </div>
  );
}
