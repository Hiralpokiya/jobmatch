// The Applications page: one column per status, one card per job.
// Each card has a dropdown to move it to another column (PATCH /api/applications/:id).
import { useEffect, useState } from "react";
import { fetchApplications, moveApplication } from "../api";
import { STATUSES, STATUS_LABELS, type Application, type Status } from "../types";

export function ApplicationsBoard() {
  const [apps, setApps] = useState<Application[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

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

  if (loading) return <div className="state">Loading applications…</div>;

  return (
    <>
      {error && <div className="error">{error}. Is the database running? (docker compose up -d)</div>}
      {apps.length === 0 && !error && (
        <div className="state">Nothing saved yet. Open a job on the Matches page and click "Save to tracker".</div>
      )}
      <div className="board">
        {STATUSES.map((status) => {
          const cards = apps.filter((a) => a.status === status);
          return (
            <section key={status} className="column" aria-label={STATUS_LABELS[status]}>
              {/* YOUR EXERCISE: show how many cards are in this column, e.g. "Applied 3" */}
              <h3>{STATUS_LABELS[status]}</h3>
              {cards.map((a) => (
                <article key={a.id} className="app-card">
                  <span className="muted">{a.company}</span>
                  <a href={a.url} target="_blank" rel="noreferrer">{a.title}</a>
                  {a.appliedAt && <span className="muted">Applied {new Date(a.appliedAt).toLocaleDateString()}</span>}
                  {a.resume && (
                    // The session cookie goes with this link, so the PDF opens like any other page.
                    <a className="app-resume" href={`/api/resumes/${a.resume.id}/pdf`} target="_blank" rel="noreferrer" title="Open the resume used for this application (PDF)">
                      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></svg>
                      {a.resume.name}
                    </a>
                  )}
                  <select
                    aria-label={`Move ${a.title}`}
                    value={a.status}
                    onChange={(e) => move(a.id, e.target.value as Status)}
                  >
                    {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                  </select>
                </article>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
