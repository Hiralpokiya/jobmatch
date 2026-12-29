// The right side of a job card: how well this job fits you, at a glance.
//   ring   = where it ranks among today's matches (resume similarity + skills), e.g. above 92% of them
//   bar    = how many of the tools the job names are on your resume
//   chips  = which ones you have (✓) and which you're missing (+)
//   pills  = why it passed your filters ("early-career title", "sponsors visas"...)
import type { Match } from "../types";

const FIT = {
  strong: { label: "Strong match", note: "One of your best fits today" },
  good: { label: "Good match", note: "Worth a look" },
  possible: { label: "Possible match", note: "Some gaps to check" },
} as const;

function Ring({ value, fit }: { value: number | null; fit: Match["fit"] }) {
  const r = 29;
  const c = 2 * Math.PI * r;
  const pct = value === null ? 0 : Math.max(4, Math.min(100, value));
  return (
    <svg className={`fit-ring ring-${fit ?? "none"}`} viewBox="0 0 72 72" width="72" height="72" role="img"
      aria-label={value === null ? "Not scored" : `Ranks above ${value}% of today's jobs`}>
      <title>Where this job ranks among today's matches for your resume</title>
      <circle cx="36" cy="36" r={r} className="ring-track" />
      <circle cx="36" cy="36" r={r} className="ring-fill" strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 36 36)" />
      <text x="36" y="37" textAnchor="middle" dominantBaseline="middle" className="ring-text">{value === null ? "–" : `${value}%`}</text>
    </svg>
  );
}

export function FitPanel({ m, highlights }: { m: Match; highlights: string[] }) {
  // The ring shows where this job ranks among today's matches, so it always agrees with the label.
  const rank = typeof m.percentile === "number" ? m.percentile : null;
  const skills = m.skills && m.skills.total > 0 ? m.skills : null;
  const found = skills?.found ?? [];
  return (
    <aside className={`job-fit fit-panel-${m.fit ?? "none"}`} aria-label="How well it fits">
      <div className="fit-head">
        <Ring value={m.fit ? rank : null} fit={m.fit} />
        <div>
          <strong>{m.fit ? FIT[m.fit].label : "Not scored yet"}</strong>
          <span className="fit-note">
            {!m.fit ? "Add a resume to see your match"
              : rank === null ? FIT[m.fit].note
              : rank >= 99 ? "Your top match today"
              : `Above ${rank}% of today's jobs`}
          </span>
        </div>
      </div>

      {skills && (
        <div className="fit-skillbar" title={skills.missing.length ? `Not on your resume: ${skills.missing.join(", ")}` : "You have every tool it names"}>
          <div className="fit-skillbar-top">
            <span>Skills</span>
            <b>{skills.matched} of {skills.total}</b>
          </div>
          <div className="bar"><span style={{ width: `${Math.round((skills.matched / skills.total) * 100)}%` }} /></div>
        </div>
      )}

      {skills && (found.length > 0 || skills.missing.length > 0) && (
        <div className="fit-chips">
          {found.slice(0, 4).map((s) => <span key={s} className="chip-have">✓ {s}</span>)}
          {skills.missing.slice(0, 3).map((s) => <span key={s} className="chip-miss" title="Not on your resume">+ {s}</span>)}
          {found.length + skills.missing.length > 7 && <span className="chip-more">+{found.length + skills.missing.length - 7}</span>}
        </div>
      )}

      {highlights.length > 0 && (
        <div className="fit-why">{highlights.map((h) => <span key={h}>{h}</span>)}</div>
      )}
    </aside>
  );
}
