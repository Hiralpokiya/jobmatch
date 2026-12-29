// Tailor: pick one of your jobs or paste any job description (LinkedIn, a referral...), see every keyword
// it asks for and which are already on your resume, tick the missing ones you've really used, watch the
// score go up, then get a tailored version (only your real facts) to save and download.
import { useEffect, useState } from "react";
import { fetchJobs, fetchTailoredResumes, removeResume, type TailorTarget } from "../api";
import { DEFAULT_FILTERS, type JobRow, type ResumeSummary } from "../types";
import { TailorDialog } from "./TailorDialog";

export function TailorPage() {
  const [target, setTarget] = useState<TailorTarget | null>(null);
  const [mode, setMode] = useState<"jobs" | "paste">("jobs");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<JobRow[]>([]);
  const [paste, setPaste] = useState({ title: "", company: "", description: "" });
  const [versions, setVersions] = useState<ResumeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadVersions = () => fetchTailoredResumes().then(setVersions).catch(() => setVersions([]));
  useEffect(() => { void loadVersions(); }, [target]);

  // Search all collected jobs as you type (a short pause first).
  useEffect(() => {
    if (mode !== "jobs") return;
    const t = setTimeout(() => {
      fetchJobs("all", q.trim(), 1, { ...DEFAULT_FILTERS })
        .then((r) => setRows(r.jobs.slice(0, 8)))
        .catch((err) => setError((err as Error).message));
    }, 250);
    return () => clearTimeout(t);
  }, [q, mode]);

  if (target) return <TailorDialog inline target={target} onClose={() => setTarget(null)} />;

  const canCheck = paste.description.trim().length >= 100;
  return (
    <div className="tailor-page">
      <div className="tailor-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={mode === "jobs"} className={mode === "jobs" ? "active" : ""} onClick={() => setMode("jobs")}>Pick one of your jobs</button>
        <button type="button" role="tab" aria-selected={mode === "paste"} className={mode === "paste" ? "active" : ""} onClick={() => setMode("paste")}>Paste a job description</button>
      </div>

      {error && <div className="error">{error}</div>}

      {mode === "jobs" ? (
        <div className="tailor-card">
          <input className="tailor-search" type="search" placeholder="Search by company or title, e.g. Stripe or data engineer" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search jobs" />
          <ul className="tailor-results">
            {rows.map((r) => (
              <li key={r.id}>
                <div><b>{r.title}</b><span className="muted"> · {r.company}{r.location ? ` · ${r.location}` : ""}</span></div>
                <button type="button" className="btn" onClick={() => setTarget({ id: r.id, title: r.title, company: r.company })}>Tailor</button>
              </li>
            ))}
            {!rows.length && <li className="muted">No jobs found. Try another word, or paste the description instead.</li>}
          </ul>
        </div>
      ) : (
        <form className="tailor-card tailor-paste" onSubmit={(e) => { e.preventDefault(); if (canCheck) setTarget({ ...paste }); }}>
          <div className="tailor-paste-row">
            <label>Job title<input value={paste.title} onChange={(e) => setPaste({ ...paste, title: e.target.value })} placeholder="Data Engineer" /></label>
            <label>Company<input value={paste.company} onChange={(e) => setPaste({ ...paste, company: e.target.value })} placeholder="Acme" /></label>
          </div>
          <label>Job description
            <textarea rows={10} value={paste.description} onChange={(e) => setPaste({ ...paste, description: e.target.value })} placeholder="Paste the whole job description: responsibilities, requirements, nice-to-haves…" />
          </label>
          <div className="tailor-paste-foot">
            <span className="muted small">{canCheck ? "Ready." : "Paste at least a few lines."}</span>
            <button type="submit" className="btn btn-primary" disabled={!canCheck}>Check my resume</button>
          </div>
        </form>
      )}

      <section className="tailor-versions">
        <h2>Your tailored versions</h2>
        {versions === null ? <p className="muted">Loading…</p> : !versions.length ? (
          <p className="muted">None yet. Versions you save show here, and Apply attaches the one made for that job.</p>
        ) : (
          <ul>
            {versions.map((v) => (
              <li key={v.id}>
                <div><b>{v.name}</b><span className="muted small"> · {new Date(v.updatedAt).toLocaleDateString()}</span></div>
                <div className="tailor-version-actions">
                  <a className="btn" href={`/api/resumes/${v.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
                  <button type="button" className="chip-reset" onClick={() => { if (window.confirm(`Delete "${v.name}"?`)) void removeResume(v.id).then(loadVersions); }}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
