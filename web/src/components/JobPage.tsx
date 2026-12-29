// The full page for one job (opened from a job title).
//   Left:  tabs for Description / Resume match / Referral
//   Right: a card that stays in view while you scroll: Apply, how well it fits, why it's listed.
import { useEffect, useState } from "react";
import { fetchJob } from "../api";
import type { JobFull, KeywordReport, Match } from "../types";
import { placeLabel } from "../places";
import { LEVEL_LABEL, WORK_LABEL, companyColor, isOld, timeAgo, yearsLabel } from "../jobInfo";
import { FitBadge } from "./FitBadge";
import { ResumeMatch } from "./ResumeMatch";
import { ReferralBox } from "./ReferralBox";
import { Description } from "./Description";

type Tab = "description" | "match" | "referral";
const TABS: [Tab, string][] = [["description", "Description"], ["match", "Resume match"], ["referral", "Referral"]];
const FIT_TEXT = { strong: "Strong match", good: "Good match", possible: "Possible match" } as const;

interface Props {
  match: Match;
  onBack: () => void;
  onApply: (match: Match) => void;   // Quick Apply
  onTailor: (match: Match) => void;  // "Tailor resume first" (the tailoring pop-up, then apply)
  message?: string | null; // e.g. "Your browser blocked the new tab…"
}

export function JobPage({ match, onBack, onApply, onTailor, message }: Props) {
  const [tab, setTab] = useState<Tab>("description");
  const [job, setJob] = useState<JobFull | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<KeywordReport | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    setTab("description");
    setJob(null);
    setError(null);
    fetchJob(match.id).then(setJob).catch((err) => setError((err as Error).message));
  }, [match.id]);

  const posted = timeAgo(match.postedAt);
  const old = isOld(match.postedAt);
  const reasons = match.reasons.filter((r) => r !== "passes all rules");
  const skillsTotal = report ? report.matched.length + report.missing.length : 0;

  return (
    <div className="jp">
      <button type="button" className="back" onClick={onBack}>← Back to matches</button>

      <header className="jp-head">
        <span className="logo logo-lg" style={{ background: companyColor(match.company) }} aria-hidden="true">
          {match.company.charAt(0).toUpperCase()}
        </span>
        <div className="jp-title">
          <span className="jp-company">{match.company}</span>
          <h1>{match.title}</h1>
          <ul className="jp-facts" aria-label="Job details">
            <li>{placeLabel(match)}</li>
            <li>{WORK_LABEL[match.workType]}</li>
            <li>{LEVEL_LABEL[match.level]}</li>
            <li>{yearsLabel(match)}</li>
            {posted && <li className={old ? "jp-old" : undefined}>{old ? `Posted ${posted} · may be filled` : `Posted ${posted}`}</li>}
          </ul>
        </div>
      </header>

      {message && <div className="result ok" role="status">{message}</div>}

      <div className="jp-grid">
        <main className="jp-main">
          <div className="jp-tabs" role="tablist" aria-label="Job sections">
            {TABS.map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>
                {label}
                {key === "match" && report && skillsTotal > 0 && <span className="jp-tab-count">{report.matched.length}/{skillsTotal}</span>}
              </button>
            ))}
          </div>

          <div className="jp-panel">
            {tab === "description" && (
              <>
                {error && <div className="error">{error}</div>}
                {!job && !error && <div className="state">Loading the job description…</div>}
                {job && <Description text={job.description} />}
              </>
            )}
            {/* Kept mounted (just hidden) so switching tabs doesn't reload them */}
            <div hidden={tab !== "match"}><ResumeMatch match={match} onReport={setReport} /></div>
            <div hidden={tab !== "referral"}><ReferralBox match={match} report={report} /></div>
          </div>
        </main>

        <aside className="jp-side" aria-label="Apply and fit">
          <div className="jp-card">
            <button type="button" className="btn btn-primary jp-apply" onClick={() => onApply(match)}>Apply</button>
            <button type="button" className="btn jp-link" onClick={() => onTailor(match)}>Tailor resume first</button>
            <a className="btn jp-link" href={match.url} target="_blank" rel="noreferrer">View original posting ↗</a>
            <button type="button" className="jp-text-btn" onClick={() => setTab("referral")}>Ask for a referral first →</button>
          </div>

          <div className={`jp-card jp-fit fit-panel-${match.fit ?? "none"}`}>
            {match.fit ? (
              <>
                <FitBadge fit={match.fit} />
                <strong>{FIT_TEXT[match.fit]}</strong>
                <span className="muted">Based on how closely the job reads like your resume (60%) and how many of its tools you have (40%), compared with today's other matches.</span>
              </>
            ) : (
              <span className="muted">Add a resume to see how well this fits.</span>
            )}
            {report && skillsTotal > 0 && (
              <button type="button" className="jp-text-btn" onClick={() => setTab("match")}>
                {report.matched.length} of {skillsTotal} job skills on your resume →
              </button>
            )}
          </div>

          {reasons.length > 0 && (
            <div className="jp-card">
              <span className="jp-card-title">Why it's listed</span>
              <ul className="jp-reasons">{reasons.map((r) => <li key={r}>✓ {r}</li>)}</ul>
            </div>
          )}
        </aside>
      </div>

      {/* Phones: the side card sits below the description, so keep Apply reachable at the bottom of the screen */}
      <div className="jp-mobile-bar">
        <a className="btn" href={match.url} target="_blank" rel="noreferrer">Posting ↗</a>
        <button type="button" className="btn btn-primary" onClick={() => onApply(match)}>Apply</button>
      </div>
    </div>
  );
}
