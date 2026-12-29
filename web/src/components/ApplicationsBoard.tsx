// The Applications page: tabs by status (with counts), search, and a list of only the tab you picked.
//   All · Saved · Referral asked · Applied · Interview · Offer · Rejected
// Change a job's status from its row (PATCH /api/applications/:id); add jobs found elsewhere with "Add an application".
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { addApplication, fetchApplications, moveApplication } from "../api";
import { companyColor } from "../jobInfo";
import { InterviewPrep } from "./InterviewPrep";
import { STATUSES, STATUS_LABELS, type Application, type Status } from "../types";

type Tab = "all" | Status;
type Sort = "latest" | "oldest" | "company";

// What an empty tab says, so a new user knows how jobs get there.
const EMPTY_HINT: Record<Tab, string> = {
  all: "Nothing tracked yet. Save or apply to a job on the Matches page, or add one you found elsewhere.",
  saved: "Jobs you save from Matches show up here.",
  referral_asked: "Jobs where you've asked someone for a referral.",
  applied: "Click Apply on a job and confirm you applied, and it shows up here.",
  interview: "Change a job's status to Interview when you hear back.",
  offer: "Offers you've received.",
  rejected: "Closed applications.",
};

// "today", "yesterday", "3 days ago", then a short date.
function since(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: days > 300 ? "numeric" : undefined });
}

const sent = (a: Application) => !!a.appliedAt && a.status !== "saved" && a.status !== "referral_asked";

// Turns the list into a CSV file and downloads it (opens in Excel or Google Sheets).
function exportCsv(rows: Application[]) {
  const cell = (v: string | null) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const lines = [
    ["Company", "Title", "Status", "Applied", "Last update", "Resume", "Referral", "URL"].join(","),
    ...rows.map((a) => [a.company, a.title, STATUS_LABELS[a.status], a.appliedAt?.slice(0, 10) ?? "", a.updatedAt.slice(0, 10), a.resume?.name ?? "", a.referralContact, a.url].map(cell).join(",")),
  ];
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
  link.download = `jobmatch-applications-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function ApplicationsBoard({ prepId, onPrepClosed }: { prepId?: number | null; onPrepClosed?: () => void } = {}) {
  const [apps, setApps] = useState<Application[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("latest");
  const [adding, setAdding] = useState(false);
  const [prepFor, setPrepFor] = useState<number | null>(prepId ?? null); // interview prep page open for this application

  useEffect(() => {
    fetchApplications()
      .then(setApps)
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  async function move(id: number, status: Status) {
    try {
      const updated = await moveApplication(id, status);
      setApps((current) => current.map((a) => (a.id === id ? updated : a)));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const counts = useMemo(() => {
    const c = Object.fromEntries(STATUSES.map((s) => [s, 0])) as Record<Status, number>;
    for (const a of apps) c[a.status]++;
    return c;
  }, [apps]);

  const q = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const list = apps.filter((a) => (tab === "all" || a.status === tab) && (!q || `${a.company} ${a.title}`.toLowerCase().includes(q)));
    const time = (a: Application) => new Date(a.updatedAt).getTime();
    if (sort === "company") return [...list].sort((a, b) => a.company.localeCompare(b.company) || time(b) - time(a));
    return [...list].sort((a, b) => (sort === "latest" ? time(b) - time(a) : time(a) - time(b)));
  }, [apps, tab, q, sort]);

  // One line under the tabs: what you're looking at.
  const sentCount = apps.filter(sent).length;
  const interviews = counts.interview + counts.offer;
  const summary = tab === "all"
    ? `${apps.length} ${apps.length === 1 ? "job" : "jobs"} tracked. ${sentCount} applied${sentCount ? `, ${interviews} ${interviews === 1 ? "interview" : "interviews"} (${Math.round((interviews / sentCount) * 100)}%)` : ""}.`
    : `${counts[tab]} ${STATUS_LABELS[tab].toLowerCase()}.`;

  if (loading) return <div className="state">Loading applications…</div>;

  const prepApp = prepFor !== null ? apps.find((a) => a.id === prepFor) : undefined;
  if (prepApp) return <InterviewPrep app={prepApp} onBack={() => { setPrepFor(null); onPrepClosed?.(); }} />;

  return (
    <div className="tracker">
      <header className="tracker-head">
        <h1>Applications</h1>
        <label className="tracker-search">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
          <span className="sr-only">Search applications</span>
          <input type="search" placeholder="Search applications" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="button" className="btn tracker-add" onClick={() => setAdding(true)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Add an application
        </button>
      </header>

      <div className="tracker-tabs" role="tablist" aria-label="Filter by status">
        {(["all", ...STATUSES] as Tab[]).map((t) => {
          const n = t === "all" ? apps.length : counts[t];
          return (
            <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>
              {t === "all" ? "All" : STATUS_LABELS[t]}
              {n > 0 && <span className={`tab-count${t === "interview" || t === "offer" ? " good" : ""}`}>{n}</span>}
            </button>
          );
        })}
      </div>

      {error && <div className="error">{error}</div>}
      <p className="tracker-summary">{summary}</p>

      <div className="tracker-bar">
        <h2>{tab === "all" ? "Every application" : STATUS_LABELS[tab]}{q && <span className="muted"> · {rows.length} matching “{query.trim()}”</span>}</h2>
        <div className="tracker-bar-tools">
          <button type="button" className="link-quiet" onClick={() => exportCsv(rows)} disabled={!rows.length}>Export CSV</button>
          <span className="sort-select">
            <select aria-label="Sort applications" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="latest">Latest activity</option>
              <option value="oldest">Oldest first</option>
              <option value="company">Company A–Z</option>
            </select>
          </span>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="tracker-empty">{q ? `No applications match “${query.trim()}”.` : EMPTY_HINT[tab]}</p>
      ) : (
        <ul className="app-list">
          {rows.map((a) => (
            <li key={a.id} className="app-row">
              <span className="app-logo" style={{ background: companyColor(a.company) }} aria-hidden="true">{a.company.charAt(0).toUpperCase()}</span>
              <div className="app-main">
                <a className="app-title" href={a.url} target="_blank" rel="noreferrer" title="Open the job posting">{a.title}</a>
                <span className="app-company">{a.company}{a.referralContact ? ` · Referral: ${a.referralContact}` : ""}</span>
              </div>
              <div className="app-when">
                <span>{sent(a) ? "Applied" : a.status === "saved" ? "Saved" : "Updated"}</span>
                <b>{since(sent(a) ? a.appliedAt! : a.updatedAt)}</b>
              </div>
              <div className="app-resume-cell">
                {a.resume ? (
                  // The session cookie goes with this link, so the PDF opens like any other page.
                  <a className="app-resume" href={`/api/resumes/${a.resume.id}/pdf`} target="_blank" rel="noreferrer" title="Open the resume used for this application (PDF)">
                    <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
                    <span>{a.resume.name}</span>
                  </a>
                ) : <span className="muted">No resume recorded</span>}
              </div>
              {(a.status === "interview" || a.status === "offer") ? (
                <button type="button" className="btn app-prep" onClick={() => setPrepFor(a.id)} title="Prepare for this interview">Prepare</button>
              ) : <span className="app-prep-space" aria-hidden="true" />}
              <select className={`app-status status-${a.status}`} aria-label={`Status of ${a.title} at ${a.company}`} value={a.status} onChange={(e) => move(a.id, e.target.value as Status)}>
                {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}

      {adding && (
        <AddApplicationDialog
          defaultStatus={tab === "all" ? "applied" : tab}
          onClose={() => setAdding(false)}
          onAdded={(a) => { setApps((current) => [a, ...current]); setAdding(false); }}
        />
      )}
    </div>
  );
}

// "Add an application": for jobs you applied to outside JobMatch (LinkedIn, a company site, a referral).
function AddApplicationDialog({ defaultStatus, onClose, onAdded }: { defaultStatus: Status; onClose: () => void; onAdded: (a: Application) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [status, setStatus] = useState<Status>(defaultStatus);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { ref.current?.showModal(); }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onAdded(await addApplication({ company: company.trim(), title: title.trim(), url: url.trim(), status }));
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="modal" aria-labelledby="add-app-title" onCancel={onClose}>
      <h2 id="add-app-title">Add an application</h2>
      <p className="muted">For a job you found outside JobMatch.</p>
      <form className="add-app-form" onSubmit={submit}>
        <label className="field">Company<input required value={company} onChange={(e) => setCompany(e.target.value)} maxLength={200} autoFocus /></label>
        <label className="field">Job title<input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} /></label>
        <label className="field">Link to the posting<input required type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <label className="field">Status
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
            {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
          </select>
        </label>
        {error && <p className="result blocked" role="alert">{error}</p>}
        <div className="actions">
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </dialog>
  );
}
