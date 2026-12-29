// One job in the list: who, what, where, how well it fits, and the actions.
// Clicking the title opens the full job page; Apply starts the apply flow.
import type { Match } from "../types";
import { placeLabel } from "../places";
import { LEVEL_LABEL, WORK_LABEL, companyColor, isOld, timeAgo, yearsLabel } from "../jobInfo";
import { FitBadge } from "./FitBadge";

interface Props {
  match: Match;
  onOpen: (id: string) => void;
  onApply: (match: Match) => void;
  onSave: (match: Match) => void;
  selected?: boolean;                 // ticked for "Apply to N"
  onSelect?: (match: Match) => void;
}

const FIT_TEXT = { strong: "Strong match", good: "Good match", possible: "Possible match" } as const;

export function JobCard({ match: m, onOpen, onApply, onSave, selected, onSelect }: Props) {
  const posted = timeAgo(m.postedAt);
  const highlights = m.reasons.filter((r) => r !== "passes all rules").slice(0, 3);

  return (
    <article className="job-card" aria-labelledby={`job-${m.id}`}>
      <div className="job-main">
        <div className="job-top">
          <span className="logo" style={{ background: companyColor(m.company) }} aria-hidden="true">
            {m.company.charAt(0).toUpperCase()}
          </span>
          <div className="job-heading">
            <div className="job-tags">
              {posted && <span className={isOld(m.postedAt) ? "tag tag-old" : "tag neutral"} title={isOld(m.postedAt) ? "Old posting: it may be always-open or already filled" : undefined}>{posted}</span>}
              <span className="tag neutral">{m.role}</span>
            </div>
            <h3 id={`job-${m.id}`}>
              <button type="button" className="job-title" onClick={() => onOpen(m.id)}>{m.title}</button>
            </h3>
            <span className="muted job-company">{m.company}</span>
          </div>
        </div>

        <ul className="job-facts" aria-label="Job details">
          <li><Icon d="M12 21s-7-6.2-7-11a7 7 0 1114 0c0 4.8-7 11-7 11z M12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z" />{placeLabel(m)}</li>
          <li><Icon d="M3 10l9-6 9 6v10H3z M9 20v-6h6v6" />{WORK_LABEL[m.workType]}</li>
          <li><Icon d="M4 20h16 M6 16l3-8 3 4 3-6 3 10" />{LEVEL_LABEL[m.level]}</li>
          <li><Icon d="M5 5h14v15H5z M5 9h14 M9 3v4 M15 3v4" />{yearsLabel(m)}</li>
        </ul>

        <div className="job-actions">
          {onSelect && (
            <label className="job-select" title="Add to your apply queue">
              <input type="checkbox" checked={!!selected} onChange={() => onSelect(m)} aria-label={`Select ${m.title} at ${m.company} to apply`} />
              <span>Select</span>
            </label>
          )}
          <button type="button" className="icon-btn" onClick={() => onSave(m)} aria-label={`Save ${m.title} to your tracker`} title="Save to tracker">
            <Icon d="M6 3h12v18l-6-4-6 4z" />
          </button>
          <button type="button" className="btn" onClick={() => onOpen(m.id)}>Details</button>
          <button type="button" className="btn btn-primary" onClick={() => onApply(m)}>Apply</button>
        </div>
      </div>

      <aside className={`job-fit fit-panel-${m.fit ?? "none"}`} aria-label="How well it fits">
        {m.fit ? <FitBadge fit={m.fit} /> : <span className="muted">Not scored</span>}
        <strong>{m.fit ? FIT_TEXT[m.fit] : "Add a resume to score"}</strong>
        {m.skills && m.skills.total > 0 && (
          <span className="fit-skills" title={m.skills.missing.length ? `Not on your resume: ${m.skills.missing.join(", ")}` : "You have every tool it names"}>
            <b>{m.skills.matched} of {m.skills.total}</b> job skills on your resume
            {m.skills.missing.length > 0 && <span className="muted"> · missing {m.skills.missing.slice(0, 3).join(", ")}{m.skills.missing.length > 3 ? "…" : ""}</span>}
          </span>
        )}
        {highlights.length > 0 && (
          <ul>{highlights.map((h) => <li key={h}>✓ {h}</li>)}</ul>
        )}
      </aside>
    </article>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}
