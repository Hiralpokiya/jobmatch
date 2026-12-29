// Interview prep for one application: what the role is about, how your resume covers each requirement,
// likely questions with how to answer from your own experience, what to review, and what to ask them.
// Anything shown as your experience is a quote the server found in your resume.
import { useEffect, useState } from "react";
import { fetchPrep, makePrep } from "../api";
import type { Application, Prep } from "../types";

const STRENGTH = { strong: "You have this", some: "Related experience", gap: "Not on your resume" } as const;

export function InterviewPrep({ app, onBack }: { app: Application; onBack: () => void }) {
  const [prep, setPrep] = useState<Prep | null>(null);
  const [state, setState] = useState<"loading" | "none" | "making" | "ready">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchPrep(app.id)
      .then((p) => { setPrep(p); setState(p ? "ready" : "none"); })
      .catch((err) => { setError((err as Error).message); setState("none"); });
  }, [app.id]);

  async function make() {
    setState("making");
    setError(null);
    try {
      setPrep(await makePrep(app.id));
      setState("ready");
    } catch (err) {
      setError((err as Error).message);
      setState(prep ? "ready" : "none");
    }
  }

  return (
    <div className="prep">
      <div className="prep-top no-print">
        <button type="button" className="btn" onClick={onBack}>← Back to Applications</button>
        {state === "ready" && (
          <div className="prep-top-actions">
            <button type="button" className="btn" onClick={() => window.print()}>Print</button>
            <button type="button" className="btn" onClick={make}>Regenerate</button>
          </div>
        )}
      </div>

      <header className="prep-head">
        <span className="prep-kicker">Interview prep</span>
        <h1>{app.title}</h1>
        <p className="muted">{app.company}</p>
        {prep?.role && <p className="prep-role">{prep.role}</p>}
      </header>

      {error && <div className="error" role="alert">{error}</div>}

      {state === "loading" && <p className="muted">Loading…</p>}
      {(state === "none" || state === "making") && (
        <div className="prep-empty">
          <p>Get a prep sheet for this interview: how your resume covers what they ask for, likely questions and how to answer them from your own experience, what to review, and good questions to ask.</p>
          <p className="muted small">Made with AI from the job description and your resume (counts as one AI use today). It never invents experience: anything not on your resume is shown as something to review.</p>
          <button type="button" className="btn btn-primary" onClick={make} disabled={state === "making"}>
            {state === "making" ? "Preparing… (about 20 seconds)" : "Make my prep"}
          </button>
        </div>
      )}

      {state === "ready" && prep && <PrepView prep={prep} resumeName={app.resume?.name} />}
    </div>
  );
}

// The prep sheet itself (also used on the Interview page for any job).
export function PrepView({ prep, resumeName }: { prep: Prep; resumeName?: string }) {
  const strong = prep.requirements.filter((r) => r.strength !== "gap").length;
  return (
        <>
          {!prep.hadDescription && <p className="prep-note">The job description wasn't available, so this is based on the title. Questions may be more general.</p>}

          <section className="prep-section">
            <h2>How you match <span className="muted">· {strong} of {prep.requirements.length} covered</span></h2>
            <ul className="prep-reqs">
              {prep.requirements.map((r) => (
                <li key={r.skill} className={`req req-${r.strength}`}>
                  <div className="req-top"><b>{r.skill}</b><span className="req-tag">{STRENGTH[r.strength]}</span></div>
                  {r.evidence ? <q className="req-quote">{r.evidence}</q> : <span className="muted small">Review it before the interview (see below).</span>}
                </li>
              ))}
            </ul>
          </section>

          <section className="prep-section">
            <h2>Likely technical questions</h2>
            <ol className="prep-qs">
              {prep.technical.map((t) => <li key={t.question}><b>{t.question}</b><span>{t.tip}</span></li>)}
            </ol>
          </section>

          <section className="prep-section">
            <h2>Likely behavioral questions</h2>
            <ol className="prep-qs">
              {prep.behavioral.map((b) => (
                <li key={b.question}>
                  <b>{b.question}</b>
                  {b.story
                    ? <span>Build your answer on: <q>{b.story}</q> (situation, what you did, the result).</span>
                    : <span className="muted">No matching story on your resume: think of one from school projects or past work.</span>}
                </li>
              ))}
            </ol>
          </section>

          {prep.review.length > 0 && (
            <section className="prep-section">
              <h2>Review before the interview</h2>
              <ul className="prep-review">{prep.review.map((r) => <li key={r.topic}><b>{r.topic}</b> · {r.why}</li>)}</ul>
            </section>
          )}

          {prep.ask.length > 0 && (
            <section className="prep-section">
              <h2>Questions to ask them</h2>
              <ul className="prep-ask">{prep.ask.map((q) => <li key={q}>{q}</li>)}</ul>
            </section>
          )}

          <p className="muted small">Made {new Date(prep.createdAt).toLocaleString()} from the job description and {resumeName ? `"${resumeName}"` : "your resume"}.</p>
        </>
  );
}
