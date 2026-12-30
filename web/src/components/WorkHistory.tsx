// Work history on the Profile page: the jobs the extension types into "Employment" sections.
// "Fill from my resume" reads them from your active resume; you check them, then Save the profile.
import { useState } from "react";
import { workHistoryFromResume } from "../api";
import type { WorkEntry } from "../types";

const empty = (): WorkEntry => ({ title: "", company: "", start: "", end: "", current: false });

export function WorkHistory({ jobs, onChange }: { jobs: WorkEntry[]; onChange: (jobs: WorkEntry[]) => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const update = (i: number, patch: Partial<WorkEntry>) =>
    onChange(jobs.map((j, k) => (k === i ? { ...j, ...patch, ...(patch.current ? { end: "" } : {}) } : j)));
  const move = (i: number, by: number) => {
    const next = [...jobs];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onChange(next);
  };

  async function fromResume() {
    setBusy(true);
    setNote(null);
    try {
      const found = await workHistoryFromResume();
      if (!found.length) setNote("No jobs found on your active resume. Add them below.");
      else {
        onChange(found);
        setNote(`Found ${found.length} job${found.length === 1 ? "" : "s"} on your resume. Check the dates, then click Save.`);
      }
    } catch (err) {
      setNote((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="profile-card">
      <legend>Work history</legend>
      <p className="muted work-intro">
        Typed into the <strong>Employment</strong> sections many applications ask for, newest job first. The extension clicks "Add" for each extra job.
      </p>
      <div className="work-actions">
        <button type="button" className="btn btn-secondary" onClick={fromResume} disabled={busy}>
          {busy ? "Reading your resume…" : jobs.length ? "Replace from my resume" : "Fill from my resume"}
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => onChange([...jobs, empty()])} disabled={jobs.length >= 10}>
          + Add job
        </button>
      </div>
      {note && <p className="work-note" role="status">{note}</p>}
      {jobs.map((j, i) => (
        <div key={i} className="work-row">
          <div className="profile-grid">
            <label>Job title<input value={j.title} onChange={(e) => update(i, { title: e.target.value })} /></label>
            <label>Company<input value={j.company} onChange={(e) => update(i, { company: e.target.value })} /></label>
            <label>Location<input value={j.location ?? ""} placeholder="optional" onChange={(e) => update(i, { location: e.target.value })} /></label>
            <label>From<input type="month" value={j.start} onChange={(e) => update(i, { start: e.target.value })} /></label>
            <label>To<input type="month" value={j.end} disabled={j.current} onChange={(e) => update(i, { end: e.target.value })} /></label>
            <label className="work-current"><input type="checkbox" checked={j.current} onChange={(e) => update(i, { current: e.target.checked })} /> I currently work here</label>
          </div>
          <div className="work-row-tools">
            <button type="button" className="link-button" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
            <button type="button" className="link-button" onClick={() => move(i, 1)} disabled={i === jobs.length - 1} aria-label="Move down">↓</button>
            <button type="button" className="link-button danger" onClick={() => onChange(jobs.filter((_, k) => k !== i))}>Remove</button>
          </div>
        </div>
      ))}
    </fieldset>
  );
}
