// Right-hand panel for the selected job.
import { useEffect, useState } from "react";
import type { Match } from "../types";
import { placeLabel } from "../places";
import { FitBadge } from "./FitBadge";

const CHECKS = [
  "No senior or internship title",
  "No clearance or US-citizenship language",
  'No "no sponsorship" language',
  "Asks for 2 years or less (or doesn't say)",
  "Software or data role in the US",
];

interface Props {
  match: Match | null;
  onApply: (match: Match) => void; // App opens the posting and asks "Did you apply?" when you come back
  message: string | null;          // e.g. "Added to Applications"
}

export function JobDetail({ match, onApply, message }: Props) {
  // Which city's posting to apply to (only matters when the job is in several cities).
  const [postingIndex, setPostingIndex] = useState(0);
  useEffect(() => setPostingIndex(0), [match?.id]);
  if (!match) {
    return <aside className="detail"><p className="muted">Select a job to see why it made the list.</p></aside>;
  }
  return (
    <aside className="detail" aria-label="Selected job">
      <div>
        <span className="muted" style={{ fontSize: 13 }}>
          {match.company} · {placeLabel(match)}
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
        {match.postings.length > 1 && (
          <label className="city-pick">
            <span>Posted in {match.postings.length} cities. Apply for:</span>
            <select value={postingIndex} onChange={(e) => setPostingIndex(Number(e.target.value))}>
              {match.postings.map((p, i) => <option key={p.url} value={i}>{p.location || "Location not listed"}</option>)}
            </select>
          </label>
        )}
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            const posting = match.postings[postingIndex] ?? match.postings[0];
            onApply({ ...match, url: posting?.url ?? match.url, location: posting?.location ?? match.location });
          }}
        >
          Apply
        </button>
      </div>
      {message && <p className="muted" role="status" style={{ margin: 0, fontSize: 13 }}>{message}</p>}
    </aside>
  );
}
