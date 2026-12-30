// ATS check: a score and a pass / check / fix list for resume text against one job.
// text omitted = your active resume (step 1 of tailoring).
import { useEffect, useState } from "react";
import { atsCheckFor, type TailorTarget } from "../api";
import type { AtsReport } from "../types";

const ICON = { pass: "✓", warn: "!", fail: "✕" } as const;
const WORD = { pass: "Good", warn: "Check", fail: "Fix" } as const;

export function AtsPanel({ target, text, auto = true }: { target: TailorTarget; text?: string; auto?: boolean }) {
  const [report, setReport] = useState<AtsReport | null>(null);
  const [checkedText, setCheckedText] = useState<string | undefined | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      setReport(await atsCheckFor(target, text));
      setCheckedText(text);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { if (auto) void run(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const stale = report && checkedText !== text;
  const tone = (s: number) => (s >= 80 ? "good" : s >= 60 ? "fair" : "low");

  if (!report) {
    return (
      <div className="ats-panel">
        {error && <div className="error">{error}</div>}
        <button type="button" className="btn" onClick={run} disabled={busy}>{busy ? "Checking…" : "Run ATS check"}</button>
      </div>
    );
  }
  const fixes = report.checks.filter((c) => c.status !== "pass").length;
  return (
    <div className="ats-panel">
      <div className="ats-head">
        <div className={`ats-score ats-${tone(report.score)}`} aria-label={`ATS score ${report.score} out of 100`}>
          <strong>{report.score}</strong><span>/100</span>
        </div>
        <div>
          <h3>ATS check</h3>
          <p className="muted">{fixes ? `${fixes} thing${fixes > 1 ? "s" : ""} to improve. Fix what's true for you; never add skills you don't have.` : "Looks ATS-ready."}</p>
        </div>
        <button type="button" className="btn btn-small" onClick={run} disabled={busy}>{busy ? "Checking…" : stale ? "Re-check (edited)" : "Re-check"}</button>
      </div>
      {error && <div className="error">{error}</div>}
      <ul className="ats-list">
        {report.checks.map((c) => (
          <li key={c.id} className={`ats-item ats-${c.status}`}>
            <span className="ats-icon" aria-hidden="true">{ICON[c.status]}</span>
            <div>
              <b>{c.label}</b> <span className="ats-word">{WORD[c.status]}</span>
              <p>{c.detail}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
