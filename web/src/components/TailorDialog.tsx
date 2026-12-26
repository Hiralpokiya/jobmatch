// Pop-up that asks the server for a tailored resume, then lets you review, edit, save or print it.
// Anything the checker thinks isn't in your real resume is listed at the top: fix or remove it before using.
import { useEffect, useRef, useState } from "react";
import { saveResumeText, tailorJob } from "../api";
import { printResume } from "../resumeFormat";
import type { Match, TailorResult } from "../types";
import { ResumePreview } from "./ResumePreview";

interface Props {
  match: Match;
  onClose: () => void;
  onContinue?: () => void; // when opened from Apply: "Continue to apply"
}

export function TailorDialog({ match, onClose, onContinue }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<TailorResult | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [view, setView] = useState<"preview" | "edit">("preview");

  useEffect(() => {
    ref.current?.showModal();
    tailorJob(match.id)
      .then((r) => { setResult(r); setText(r.text); })
      .catch((err) => setError((err as Error).message));
  }, [match.id]);

  const versionName = `${match.company} - ${match.title}`.slice(0, 80);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      await saveResumeText(versionName, text);
      setMessage(`Saved as "${versionName}" on your Resumes page.`);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setSaving(false);
    }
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

  const pct = (n: number) => `${Math.round(n * 100)}%`;

  return (
    <dialog ref={ref} className="modal modal-wide" aria-labelledby="tailor-title" onCancel={onClose}>
      <div className="modal-head">
        <div>
          <h2 id="tailor-title">Tailored resume</h2>
          <p className="muted">{match.title} · {match.company}</p>
        </div>
        <button type="button" className="btn btn-small" onClick={onClose}>Close</button>
      </div>

      {!result && !error && <div className="state">Tailoring with your real resume… this takes about 10–20 seconds.</div>}
      {error && <div className="error">{error}</div>}

      {result && (
        <>
          {result.flags.length > 0 ? (
            <div className="notice notice-warn" role="alert">
              <strong>Check these before using it</strong>
              They may not be in your real resume. Edit or delete them below:
              <ul>{result.flags.map((f) => <li key={f}>{f}</li>)}</ul>
            </div>
          ) : (
            <div className="result ok">Every number and skill matches your original resume.</div>
          )}

          <p className="assist-note">
            Job skills covered: <b>{pct(result.report.coverage)}</b> before → <b>{pct(result.reportAfter.coverage)}</b> after.
            {result.report.missing.length > 0 && <> Still missing (not added): {result.report.missing.join(", ")}.</>}
          </p>

          <div className="tabs" role="tablist" aria-label="View">
            <button type="button" role="tab" aria-selected={view === "preview"} onClick={() => setView("preview")}>Preview</button>
            <button type="button" role="tab" aria-selected={view === "edit"} onClick={() => setView("edit")}>Edit text</button>
          </div>
          {view === "preview" ? (
            <div className="tailor-preview"><ResumePreview text={text} /></div>
          ) : (
            <label className="field">
              <span className="sr-only">Resume text</span>
              <textarea className="resume-text" value={text} onChange={(e) => setText(e.target.value)} spellCheck />
            </label>
          )}

          <div className="editor-actions">
            {onContinue && (
              <button type="button" className="btn btn-primary" onClick={onContinue}>Continue to apply →</button>
            )}
            <button type="button" className={onContinue ? "btn" : "btn btn-primary"} onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save as resume version"}
            </button>
            <button type="button" className="btn" onClick={pdf}>Download PDF</button>
            <button type="button" className="btn" onClick={copy}>Copy text</button>
          </div>
          {message && <p className="muted assist-note" role="status">{message}</p>}
          <p className="muted assist-note">
            PDF opens your print dialog: choose "Save as PDF".{onContinue && " Download it first, then upload it on the application."} Saving doesn't change which resume is used for matching.
          </p>
        </>
      )}
    </dialog>
  );
}
