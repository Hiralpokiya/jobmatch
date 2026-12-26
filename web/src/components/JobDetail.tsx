// Right-hand panel for the selected job.
import type { Match } from "../types";
import { FitBadge } from "./FitBadge";

const CHECKS = [
  "No senior or internship title",
  "No clearance or US-citizenship language",
  'No "no sponsorship" language',
  "Asks for 2 years or less (or doesn't say)",
  "Software or data role in the US",
];

export function JobDetail({ match }: { match: Match | null }) {
  if (!match) {
    return <aside className="detail"><p className="muted">Select a job to see why it made the list.</p></aside>;
  }
  return (
    <aside className="detail" aria-label="Selected job">
      <div>
        <span className="muted" style={{ fontSize: 13 }}>
          {match.company} · {match.location || (match.remote ? "Remote" : "Location not listed")}
        </span>
        <h2>{match.title}</h2>
        {match.fit && <div style={{ marginTop: 8 }}><FitBadge fit={match.fit} /></div>}
      </div>

      <div className="notice">
        <strong>Referral first</strong>
        Many hiring systems can't record a referral after you apply. Message your contact first, then apply after
        they reply or after 4 days.
      </div>

      <div>
        <h3>Why it's here</h3>
        <div className="tags" style={{ marginBottom: 12 }}>
          {match.reasons.map((r) => <span key={r} className="tag">{r}</span>)}
        </div>
        {CHECKS.map((c) => (
          <div key={c} className="check">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#166534" strokeWidth="2.4" strokeLinecap="round" style={{ flex: "none", marginTop: 1 }}>
              <path d="M5 12l5 5L19 8" />
            </svg>
            <span>{c}</span>
          </div>
        ))}
      </div>

      <div>
        <h3>Honest tailoring</h3>
        <div className="placeholder">Coming in week 3: a tailored resume for this job, with every claim checked against your real resume.</div>
      </div>

      <div className="actions">
        <button type="button" className="btn btn-primary" disabled title="Coming soon">Draft referral note</button>
        <a className="btn" href={match.url} target="_blank" rel="noreferrer">Open posting</a>
      </div>
    </aside>
  );
}
