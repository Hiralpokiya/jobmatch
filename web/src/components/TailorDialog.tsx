// Tailoring in three steps:
//   1. See your match   - score, job title, years, which of the job's keywords you have
//   2. Choose keywords  - tick only the missing keywords you've really used (with an optional note)
//   3. Review           - the AI rewrites using your resume + only what you confirmed; preview, edit, save, PDF
import { forwardRef, useEffect, useRef, useState, type ReactNode } from "react";
import { fetchKeywordsFor, fetchProfile, saveResumeText, tailorFor, type TailorTarget } from "../api";
import { printResume } from "../resumeFormat";
import type { KeywordReport, TailorResult } from "../types";
import { ResumePreview } from "./ResumePreview";
import { AtsPanel } from "./AtsPanel";
import { BulletsPanel } from "./BulletsPanel";

interface Props {
  target: TailorTarget;    // a JobMatch job (id) or a pasted job description
  inline?: boolean;        // on the Tailor page instead of a pop-up
  onClose: () => void;
  onContinue?: () => void; // when opened from Apply: "Continue to apply"
}

type Step = 1 | 2 | 3;
const STEPS = ["See your match", "Choose keywords", "Review your resume"];

// Out of 10, from the share of the job's keywords on your resume.
const score10 = (have: number, total: number) => (total ? Math.round((have / total) * 100) / 10 : 0);
const scoreLabel = (s: number) => (s >= 7.5 ? "Strong" : s >= 5 ? "Fair" : "Needs work");

export function TailorDialog({ target: match, inline, onClose, onContinue }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const jobKey = match.id ?? `${match.title}|${match.company}|${match.description?.length ?? 0}`;
  const [step, setStep] = useState<Step>(1);
  const [report, setReport] = useState<KeywordReport | null>(null);
  const [myYears, setMyYears] = useState<string>("");
  const [myTitle, setMyTitle] = useState<string>("");
  const [picked, setPicked] = useState<Record<string, string | undefined>>({}); // skill -> note ("" = ticked, no note)
  const [result, setResult] = useState<TailorResult | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedText, setSavedText] = useState<string | null>(null);
  const [view, setView] = useState<"preview" | "edit" | "ats" | "bullets">("preview");
  const [showAts, setShowAts] = useState(false);

  useEffect(() => {
    if (!inline) ref.current?.showModal();
    fetchKeywordsFor(match).then(setReport).catch((err) => setError((err as Error).message));
    fetchProfile().then((p) => { setMyYears(p.yearsExperience ?? ""); setMyTitle(p.currentTitle ?? ""); }).catch(() => {});
  }, [jobKey]);

  const total = report ? report.matched.length + report.missing.length : 0;
  const confirmed = Object.entries(picked).filter(([, note]) => note !== undefined).map(([skill, note]) => ({ skill, note: note || undefined }));
  const before = report ? score10(report.matched.length, total) : 0;
  const after = report ? score10(report.matched.length + confirmed.length, total) : 0;

  async function generate() {
    setStep(3);
    setResult(null);
    setError(null);
    setMessage(null);
    try {
      const r = await tailorFor(match, confirmed);
      setResult(r);
      setText(r.text);
      setSavedText(null);
      setView("preview");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const versionName = `${match.company} - ${match.title}`.slice(0, 80);

  async function save(): Promise<boolean> {
    if (savedText === text) return true;
    setSaving(true);
    setMessage(null);
    try {
      // A pasted job has no JobMatch id: its versions are kept under "manual:" + the job's name.
      await saveResumeText(versionName, text, match.id ?? `manual:${versionName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`);
      setSavedText(text);
      setMessage(`Saved for this job. It shows on this application in Applications, and the autofill extension attaches it.`);
      return true;
    } catch (err) {
      setMessage((err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  // Open the posting right away, in the same click: browsers block new tabs opened after waiting
  // (even for a quick save). The save finishes in the background.
  function saveAndContinue() {
    void save();
    onContinue?.();
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Copied.");
    } catch {
      setMessage("Couldn't copy. Select the text and press Cmd+C.");
    }
  }

  function pdf() {
    if (!printResume(text, versionName)) setMessage("Your browser blocked the pop-up. Allow pop-ups for localhost and try again.");
  }

  const toggle = (skill: string) => setPicked((p) => ({ ...p, [skill]: p[skill] === undefined ? "" : undefined }));
  const setNote = (skill: string, note: string) => setPicked((p) => ({ ...p, [skill]: note }));

  const yearsOk = report?.minYears == null || (myYears !== "" && Number(myYears) >= report.minYears);

  return (
    <Wrap inline={inline} ref={ref} onCancel={onClose}>
      <div className="modal-head">
        <div>
          <h2 id="tailor-title">Tailor your resume</h2>
          <p className="muted">{match.title} · {match.company}</p>
        </div>
        <button type="button" className="btn btn-small" onClick={onClose}>{inline ? "← Change job" : "Close"}</button>
      </div>

      <ol className="stepper" aria-label="Steps">
        {STEPS.map((label, i) => (
          <li key={label} className={step === i + 1 ? "current" : step > i + 1 ? "done" : ""} aria-current={step === i + 1 ? "step" : undefined}>
            <span className="step-num">{step > i + 1 ? "✓" : i + 1}</span>{label}
          </li>
        ))}
      </ol>

      {error && <div className="error">{error}</div>}
      {!report && !error && <div className="state">Comparing your resume with this job…</div>}

      {/* ---------- Step 1: see your match ---------- */}
      {report && step === 1 && (
        <>
          <div className="match-hero">
            <div>
              <h3>{before >= 7.5 ? "Your resume is a strong match" : before >= 5 ? "Your resume is a partial match" : "Your resume is missing a lot of this job's keywords"}</h3>
              <p className="muted">{total ? `${report.matched.length} of ${total} keywords from this job are on your resume.` : "This posting doesn't list keywords we recognise."}</p>
            </div>
            <div className={`gauge gauge-${scoreLabel(before).replace(" ", "-").toLowerCase()}`} aria-label={`Match score ${before} out of 10`}>
              <strong>{before}</strong><span>/10 · {scoreLabel(before)}</span>
            </div>
          </div>

          <table className="compare">
            <tbody>
              <tr>
                <th scope="row">Job title</th>
                <td>{report.jobTitle ?? match.title}</td>
                <td>{myTitle || <span className="muted">Add your current title on the Profile page</span>}</td>
              </tr>
              <tr>
                <th scope="row">Years of experience <span className={yearsOk ? "ok-dot" : "warn-dot"} aria-label={yearsOk ? "OK" : "Check"} /></th>
                <td>{report.minYears == null ? "Not stated" : `${report.minYears}+ years`}</td>
                <td>{myYears ? `${myYears} years` : <span className="muted">Add it on the Profile page</span>}</td>
              </tr>
              <tr>
                <th scope="row">Keywords ({report.matched.length}/{total})</th>
                <td colSpan={2}>
                  <div className="tags">
                    {report.matched.map((s) => <span key={s} className="tag tag-have">✓ {s}</span>)}
                    {report.missing.map((s) => <span key={s} className="tag tag-gap">{s}</span>)}
                  </div>
                </td>
              </tr>
            </tbody>
          </table>

          {showAts ? (
            <AtsPanel target={match} />
          ) : (
            <button type="button" className="link-button ats-open" onClick={() => setShowAts(true)}>Run a full ATS check on your current resume</button>
          )}

          <div className="editor-actions">
            {report.missing.length > 0 ? (
              <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>Next: choose keywords →</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={generate}>Tailor my resume →</button>
            )}
          </div>
        </>
      )}

      {/* ---------- Step 2: choose keywords ---------- */}
      {report && step === 2 && (
        <>
          <p className="assist-note">
            Tick only the keywords you've <b>really used</b> (a job, a project, a class). Unticked keywords are never added.
            A short note on how you used it lets the AI mention it in a bullet.
          </p>
          <ul className="kw-list">
            {report.missing.map((skill) => {
              const on = picked[skill] !== undefined;
              return (
                <li key={skill} className={on ? "on" : ""}>
                  <label className="kw-check">
                    <input type="checkbox" checked={on} onChange={() => toggle(skill)} />
                    <span><b>{skill}</b> <span className="muted">· I've used this</span></span>
                  </label>
                  {on && (
                    <input
                      className="kw-note"
                      value={picked[skill] ?? ""}
                      maxLength={300}
                      placeholder={`Optional: how? e.g. "used in a class project to …"`}
                      aria-label={`How you used ${skill}`}
                      onChange={(e) => setNote(skill, e.target.value)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
          <p className="assist-note">
            Match score: <b>{before}</b> now → <b>{after}</b> with {confirmed.length} keyword{confirmed.length === 1 ? "" : "s"} you confirmed.
          </p>
          <div className="editor-actions">
            <button type="button" className="btn" onClick={() => setStep(1)}>← Back</button>
            <button type="button" className="btn btn-primary" onClick={generate}>
              {confirmed.length ? `Tailor with ${confirmed.length} keyword${confirmed.length === 1 ? "" : "s"} →` : "Tailor without adding keywords →"}
            </button>
          </div>
        </>
      )}

      {/* ---------- Step 3: review ---------- */}
      {step === 3 && !result && !error && <div className="state">Tailoring with your real resume… this takes about 10–20 seconds.</div>}
      {step === 3 && result && (
        <>
          {result.flags.length > 0 ? (
            <div className="notice notice-warn" role="alert">
              <strong>Check these before using it</strong>
              They may not be in your real resume. Edit or delete them:
              <ul>{result.flags.map((f) => <li key={f}>{f}</li>)}</ul>
            </div>
          ) : (
            <div className="result ok">Everything matches your resume and the keywords you confirmed.</div>
          )}
          <p className="assist-note">
            Keywords covered: <b>{Math.round(result.report.coverage * 100)}%</b> before → <b>{Math.round(result.reportAfter.coverage * 100)}%</b> after.
          </p>

          <div className="tabs" role="tablist" aria-label="View">
            <button type="button" role="tab" aria-selected={view === "preview"} onClick={() => setView("preview")}>Preview</button>
            <button type="button" role="tab" aria-selected={view === "edit"} onClick={() => setView("edit")}>Edit text</button>
            <button type="button" role="tab" aria-selected={view === "ats"} onClick={() => setView("ats")}>ATS check</button>
            <button type="button" role="tab" aria-selected={view === "bullets"} onClick={() => setView("bullets")}>Stronger bullets</button>
          </div>
          {view === "preview" && <div className="tailor-preview"><ResumePreview text={text} /></div>}
          {view === "edit" && (
            <label className="field">
              <span className="sr-only">Resume text</span>
              <textarea className="resume-text" value={text} onChange={(e) => setText(e.target.value)} spellCheck />
            </label>
          )}
          {view === "ats" && <AtsPanel target={match} text={text} />}
          {view === "bullets" && (
            <BulletsPanel
              target={match}
              text={text}
              onApply={(next, n) => { setText(next); setMessage(`Updated ${n} bullet${n === 1 ? "" : "s"}. Check the Preview, then save.`); }}
            />
          )}

          <div className="editor-actions">
            {onContinue && (
              <button type="button" className="btn btn-primary" onClick={saveAndContinue} disabled={saving}>Continue to apply →</button>
            )}
            <button type="button" className={onContinue ? "btn" : "btn btn-primary"} onClick={save} disabled={saving}>
              {saving ? "Saving…" : savedText === text ? "Saved ✓" : "Save for this job"}
            </button>
            <button type="button" className="btn" onClick={pdf}>Download PDF</button>
            <button type="button" className="btn" onClick={copy}>Copy text</button>
            <button type="button" className="chip-reset" onClick={() => setStep(report?.missing.length ? 2 : 1)}>← Change keywords</button>
          </div>
          {message && <p className="muted assist-note" role="status">{message}</p>}
        </>
      )}
    </Wrap>
  );
}

// A pop-up (<dialog>) normally; a plain section on the Tailor page.
const Wrap = forwardRef<HTMLDialogElement, { inline?: boolean; onCancel: () => void; children: ReactNode }>(function Wrap({ inline, onCancel, children }, ref) {
  return inline
    ? <section className="tailor-inline" aria-labelledby="tailor-title">{children}</section>
    : <dialog ref={ref} className="modal modal-wide" aria-labelledby="tailor-title" onCancel={onCancel}>{children}</dialog>;
});
