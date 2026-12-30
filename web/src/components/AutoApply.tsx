// Guarded auto-apply: the confirmation before it starts, and the live progress panel.
// The extension does the work in background tabs; this page shows what's happening and lets you cancel.
import { useEffect, useRef, useState } from "react";
import { applyUrl, autoApplicable, autoCancel, autoClear, autoOpen, autoStatus, autoStop, type AutoItem, type AutoState } from "../extension";
import type { Match } from "../types";

export function AutoApplyConfirm({ jobs, onStart, onClose }: { jobs: Match[]; onStart: (allowAI: boolean) => void; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [allowAI, setAllowAI] = useState(false);
  const [understood, setUnderstood] = useState(false);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className="modal" aria-labelledby="auto-title" onCancel={onClose}>
      <h2 id="auto-title">Auto-apply to {jobs.length} job{jobs.length === 1 ? "" : "s"}</h2>
      {(() => {
        const ok = jobs.filter((j) => autoApplicable(applyUrl(j))).length;
        return (
          <p className={ok === jobs.length ? "muted" : "auto-warn"}>
            {ok === jobs.length
              ? `All ${jobs.length} link to a company application form.`
              : `${ok} of ${jobs.length} can be auto-applied. The other ${jobs.length - ok} link to a job board (Adzuna, Workday, iCIMS…) instead of a company application form, so they'll be listed under Needs you with a link to apply yourself.`}
          </p>
        );
      })()}
      <p>JobMatch opens each application in a minimized window (nothing opens in front of you), fills it from your profile and resume, and submits it <b>only when it's clearly safe</b>:</p>
      <ul className="auto-rules">
        <li>every required question is answered from your profile, and nothing is flagged to check</li>
        <li>no CAPTCHA, bot check or login on the page (those are left for you)</li>
        <li>a single-page form with one clear Submit button</li>
        <li>a 10-second countdown on this page before each one, with Cancel</li>
      </ul>
      <p className="muted small">Anything else goes to <b>Needs you</b>: click Open to finish it yourself. Keep Chrome open while it runs. Submitted jobs are saved to Applications with the resume used.</p>
      <label className="toggle-row"><input type="checkbox" checked={allowAI} onChange={(e) => setAllowAI(e.target.checked)} />
        <span>Allow AI-written answers to open questions (drafted from your resume; answers that mention anything not on your resume still go to Needs you)</span></label>
      <label className="toggle-row"><input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
        <span>I understand these applications are submitted in my name, and my profile answers (work authorization, sponsorship) are correct.</span></label>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={!understood} onClick={() => onStart(allowAI)}>Start auto-apply</button>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}

const LABEL: Record<AutoItem["status"], string> = {
  waiting: "Waiting", filling: "Filling…", countdown: "Submitting in", submitting: "Submitting…",
  submitted: "Submitted", needs: "Needs you", stopped: "Not started",
};

export function AutoApplyPanel({ onFinished }: { onFinished: () => void }) {
  const [state, setState] = useState<AutoState | null>(null);
  const [now, setNow] = useState(Date.now());
  const [open, setOpen] = useState(true);
  const finishedOnce = useRef(false);
  const finished = useRef(onFinished);
  finished.current = onFinished; // latest callback, without restarting the timer

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const r = await autoStatus();
      if (!alive) return;
      setState(r.ok ? r.state ?? null : null);
      setNow(Date.now());
      if (r.state && !r.state.running && !finishedOnce.current) { finishedOnce.current = true; finished.current(); }
      if (r.state?.running) finishedOnce.current = false;
    };
    void tick();
    const t = setInterval(tick, 1000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  if (!state) return null;
  const count = (st: AutoItem["status"]) => state.items.filter((i) => i.status === st).length;
  return (
    <aside className={`auto-panel${open ? "" : " closed"}`} aria-label="Auto-apply progress">
      <header>
        <button type="button" className="auto-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <b>Auto-apply</b>
          <span className="muted">{state.running ? "running" : "done"} · {count("submitted")} submitted · {count("needs")} need you</span>
        </button>
        {state.running
          ? <button type="button" className="chip-reset" onClick={() => void autoStop()}>Stop</button>
          : <button type="button" className="chip-reset" onClick={() => void autoClear().then(() => setState(null))}>Close</button>}
      </header>
      {open && (
        <ol>
          {state.items.map((it, i) => (
            <li key={`${it.job.id}-${i}`} className={`auto-item s-${it.status}`}>
              <div className="auto-job"><b>{it.job.title}</b><span className="muted"> · {it.job.company}</span></div>
              <div className="auto-status">
                <span className="auto-chip">{LABEL[it.status]}{it.status === "countdown" && it.until ? ` ${Math.max(0, Math.ceil((it.until - now) / 1000))}s` : ""}</span>
                {it.status === "countdown" && <button type="button" className="link-button" onClick={() => void autoCancel(i)}>Cancel</button>}
                {it.status === "needs" && it.tabId && <button type="button" className="link-button" onClick={() => void autoOpen(i)}>Open</button>}
              </div>
              {it.status === "needs" && it.reasons.length > 0 && <ul className="auto-reasons">{it.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}
