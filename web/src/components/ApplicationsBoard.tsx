// The Applications page: a summary row, a search box, and one column per status (left to right, like a pipeline).
// Each card has a status menu to move it to another column (PATCH /api/applications/:id).
import { useEffect, useMemo, useState } from "react";
import { fetchApplications, moveApplication } from "../api";
import { companyColor } from "../jobInfo";
import { STATUSES, STATUS_LABELS, type Application, type Status } from "../types";

// What an empty column says, so a new user knows how cards get there.
const EMPTY_HINT: Record<Status, string> = {
  saved: "Save a job from Matches to keep it here.",
  referral_asked: "Jobs where you've asked someone to refer you.",
  applied: "Click Apply on a job and confirm you applied.",
  interview: "Move a card here when you get an interview.",
  offer: "Offers you've received.",
  rejected: "Closed applications.",
};

// "today", "yesterday", "3 days ago", then a short date.
function since(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function when(a: Application): string {
  if (a.appliedAt && a.status !== "saved" && a.status !== "referral_asked") return `Applied ${since(a.appliedAt)}`;
  return `${a.status === "saved" ? "Saved" : "Updated"} ${since(a.updatedAt)}`;
}

export function ApplicationsBoard() {
  const [apps, setApps] = useState<Application[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetchApplications()
      .then(setApps)
      .catch((err) => setError((err as Error).message))
      .finally(() => setLoading(false));
  }, []);

  async function move(id: number, status: Status) {
    try {
      const updated = await moveApplication(id, status);
      // Replace just the card that changed; React re-renders it into its new column.
      setApps((current) => current.map((a) => (a.id === id ? updated : a)));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  // Counts for the summary row. "Applied" counts everything you've sent, wherever it is now.
  const stats = useMemo(() => {
    const count = (...s: Status[]) => apps.filter((a) => s.includes(a.status)).length;
    const sent = count("applied", "interview", "offer", "rejected");
    const interviews = count("interview", "offer");
    return {
      tracked: apps.length,
      sent,
      interviews,
      offers: count("offer"),
      rate: sent ? Math.round((interviews / sent) * 100) : 0,
    };
  }, [apps]);

  const q = query.trim().toLowerCase();
  const shown = q ? apps.filter((a) => `${a.company} ${a.title}`.toLowerCase().includes(q)) : apps;

  if (loading) return <div className="state">Loading applications…</div>;

  return (
    <div className="tracker">
      {error && <div className="error">{error}</div>}

      <div className="tracker-stats">
        <div className="stat"><span className="stat-label">Tracked</span><b>{stats.tracked}</b></div>
        <div className="stat"><span className="stat-label">Applied</span><b>{stats.sent}</b></div>
        <div className="stat"><span className="stat-label">Interviews</span><b>{stats.interviews}</b><span className="muted">{stats.sent ? `${stats.rate}% of applied` : "—"}</span></div>
        <div className="stat"><span className="stat-label">Offers</span><b>{stats.offers}</b></div>
      </div>

      {apps.length > 0 && (
        <div className="tracker-tools">
          <label className="tracker-search">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <span className="sr-only">Search applications</span>
            <input type="search" placeholder="Search company or title" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {q && <span className="muted">{shown.length} of {apps.length}</span>}
        </div>
      )}

      <div className="board" role="list" aria-label="Applications by status">
        {STATUSES.map((status) => {
          const cards = shown.filter((a) => a.status === status);
          return (
            <section key={status} className={`column status-${status}`} aria-label={`${STATUS_LABELS[status]}, ${cards.length}`} role="listitem">
              <h3>
                <span className="column-dot" aria-hidden="true" />
                {STATUS_LABELS[status]}
                <span className="column-count">{cards.length}</span>
              </h3>
              <div className="column-body">
                {cards.length === 0 && <p className="column-empty">{q ? "No matches" : EMPTY_HINT[status]}</p>}
                {cards.map((a) => (
                  <article key={a.id} className="app-card">
                    <div className="app-card-head">
                      <span className="app-logo" style={{ background: companyColor(a.company) }} aria-hidden="true">{a.company.charAt(0).toUpperCase()}</span>
                      <span className="app-company">{a.company}</span>
                    </div>
                    <a className="app-title" href={a.url} target="_blank" rel="noreferrer" title="Open the job posting">{a.title}</a>
                    <div className="app-meta">
                      <span>{when(a)}</span>
                      {a.referralContact && <span>Referral: {a.referralContact}</span>}
                    </div>
                    {a.resume && (
                      // The session cookie goes with this link, so the PDF opens like any other page.
                      <a className="app-resume" href={`/api/resumes/${a.resume.id}/pdf`} target="_blank" rel="noreferrer" title="Open the resume used for this application (PDF)">
                        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
                        <span>{a.resume.name}</span>
                      </a>
                    )}
                    <div className="app-card-foot">
                      <select
                        className={`app-status status-${a.status}`}
                        aria-label={`Status of ${a.title} at ${a.company}`}
                        value={a.status}
                        onChange={(e) => move(a.id, e.target.value as Status)}
                      >
                        {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                      </select>
                      <a className="app-open" href={a.url} target="_blank" rel="noreferrer" aria-label={`Open the ${a.title} posting`}>
                        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M14 4h6v6" /><path d="M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
