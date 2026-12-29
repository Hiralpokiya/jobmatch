// Interview: practise any time, not only when you have an interview.
//   Mock interview  - questions for a job (yours, pasted) or a role, one at a time, with feedback on each answer
//   Skill practice  - questions on the skills you pick (SQL, React, system design...), easy to hard
//   Prep sheet      - requirements vs your resume, likely questions, gaps, questions to ask, for any job
import { useEffect, useState } from "react";
import { fetchJobs, gradePractice, practiceQuestions, prepForJob, resumeSkills, type PracticeFor } from "../api";
import { DEFAULT_FILTERS, type AnswerFeedback, type JobRow, type PracticeContext, type PracticeQuestion, type Prep } from "../types";
import { PrepView } from "./InterviewPrep";

type Tab = "mock" | "skills" | "prep";

export function InterviewPage() {
  const [tab, setTab] = useState<Tab>("mock");
  return (
    <div className="iv">
      <div className="tailor-tabs" role="tablist">
        {([["mock", "Mock interview"], ["skills", "Skill practice"], ["prep", "Prep sheet"]] as [Tab, string][]).map(([t, label]) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{label}</button>
        ))}
      </div>
      {tab === "mock" && <MockInterview key="mock" />}
      {tab === "skills" && <SkillPractice key="skills" />}
      {tab === "prep" && <PrepSheet key="prep" />}
    </div>
  );
}

// ---- choosing what to practise for ----
function JobPicker({ allowRole, onPick, cta }: { allowRole?: boolean; onPick: (w: PracticeFor, label: string) => void; cta: string }) {
  const [mode, setMode] = useState<"role" | "jobs" | "paste">(allowRole ? "role" : "jobs");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<JobRow[]>([]);
  const [role, setRole] = useState("");
  const [paste, setPaste] = useState({ title: "", company: "", description: "" });
  useEffect(() => {
    if (mode !== "jobs") return;
    const t = setTimeout(() => {
      fetchJobs("all", q.trim(), 1, { ...DEFAULT_FILTERS }).then((r) => setRows(r.jobs.slice(0, 6))).catch(() => setRows([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, mode]);
  return (
    <div className="tailor-card">
      <div className="iv-modes">
        {allowRole && <label><input type="radio" checked={mode === "role"} onChange={() => setMode("role")} /> A role</label>}
        <label><input type="radio" checked={mode === "jobs"} onChange={() => setMode("jobs")} /> One of your jobs</label>
        <label><input type="radio" checked={mode === "paste"} onChange={() => setMode("paste")} /> Paste a job description</label>
      </div>
      {mode === "role" && (
        <form className="iv-row" onSubmit={(e) => { e.preventDefault(); if (role.trim()) onPick({ title: role.trim() }, role.trim()); }}>
          <input className="tailor-search" value={role} onChange={(e) => setRole(e.target.value)} placeholder="e.g. Junior data engineer, Full-stack developer (React, Node.js)" aria-label="Role" />
          <button type="submit" className="btn btn-primary" disabled={!role.trim()}>{cta}</button>
        </form>
      )}
      {mode === "jobs" && (
        <>
          <input className="tailor-search" type="search" placeholder="Search by company or title" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search jobs" />
          <ul className="tailor-results">
            {rows.map((r) => (
              <li key={r.id}>
                <div><b>{r.title}</b><span className="muted"> · {r.company}</span></div>
                <button type="button" className="btn" onClick={() => onPick({ jobId: r.id }, `${r.title} at ${r.company}`)}>{cta}</button>
              </li>
            ))}
            {!rows.length && <li className="muted">No jobs found. Try another word.</li>}
          </ul>
        </>
      )}
      {mode === "paste" && (
        <form className="tailor-paste" onSubmit={(e) => { e.preventDefault(); onPick({ ...paste, title: paste.title || "This job" }, `${paste.title || "This job"}${paste.company ? ` at ${paste.company}` : ""}`); }}>
          <div className="tailor-paste-row">
            <label>Job title<input value={paste.title} onChange={(e) => setPaste({ ...paste, title: e.target.value })} /></label>
            <label>Company<input value={paste.company} onChange={(e) => setPaste({ ...paste, company: e.target.value })} /></label>
          </div>
          <label>Job description<textarea rows={8} value={paste.description} onChange={(e) => setPaste({ ...paste, description: e.target.value })} /></label>
          <div className="tailor-paste-foot"><span /><button type="submit" className="btn btn-primary" disabled={paste.description.trim().length < 100}>{cta}</button></div>
        </form>
      )}
    </div>
  );
}

// ---- one practice session: a question at a time, feedback after each answer ----
function Session({ label, questions, context, onDone }: { label: string; questions: PracticeQuestion[]; context: PracticeContext; onDone: () => void }) {
  const [i, setI] = useState(0);
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<({ answer: string; feedback: AnswerFeedback } | null)[]>([]);
  const q = questions[i];
  const current = results[i];
  const finished = i >= questions.length;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const feedback = await gradePractice(q.question, answer, context);
      setResults((r) => { const n = [...r]; n[i] = { answer, feedback }; return n; });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const next = () => { setI(i + 1); setAnswer(""); setError(null); };
  const skip = () => { setResults((r) => { const n = [...r]; n[i] = null; return n; }); next(); };

  if (finished) {
    const graded = results.filter((r): r is { answer: string; feedback: AnswerFeedback } => !!r);
    const avg = graded.length ? graded.reduce((s, r) => s + r.feedback.score, 0) / graded.length : 0;
    return (
      <div className="tailor-card iv-summary">
        <span className="prep-kicker">Practice summary</span>
        <h2>{label}</h2>
        <div className="iv-avg"><Stars score={Math.round(avg)} /><b>{graded.length ? avg.toFixed(1) : "–"}</b><span className="muted">/ 5 average · {graded.length} of {questions.length} answered</span></div>
        <ol className="iv-list">
          {questions.map((qq, k) => (
            <li key={qq.question}>
              <b>{qq.question}</b>
              {results[k] ? <span className="muted"> · {results[k]!.feedback.score}/5 · {results[k]!.feedback.improve[0] ?? results[k]!.feedback.verdict}</span> : <span className="muted"> · skipped</span>}
            </li>
          ))}
        </ol>
        <div className="iv-row"><button type="button" className="btn btn-primary" onClick={onDone}>Practise again</button></div>
      </div>
    );
  }

  return (
    <div className="tailor-card iv-session">
      <div className="iv-progress">
        <span className="muted">{label}</span>
        <span className="muted">Question {i + 1} of {questions.length}</span>
      </div>
      <div className="iv-bar"><span style={{ width: `${(i / questions.length) * 100}%` }} /></div>
      <div className="iv-q">
        <div className="iv-tags">
          <span className="iv-tag">{q.type === "behavioral" ? "Behavioral" : "Technical"}</span>
          {q.skill && <span className="iv-tag">{q.skill}</span>}
          <span className={`iv-tag diff-${q.difficulty}`}>{q.difficulty}</span>
        </div>
        <h2>{q.question}</h2>
        {q.type === "behavioral" && !current && <p className="muted small">Tip: situation, what you did, and the result. Use a real project from your resume.</p>}
      </div>
      {error && <div className="error">{error}</div>}
      {!current ? (
        <>
          <textarea className="iv-answer" rows={7} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Type your answer as you'd say it in the interview…" aria-label="Your answer" disabled={busy} />
          <div className="iv-row">
            <button type="button" className="chip-reset" onClick={skip} disabled={busy}>Skip</button>
            <button type="button" className="btn btn-primary" onClick={submit} disabled={busy || answer.trim().length < 2}>{busy ? "Reviewing your answer…" : "Submit answer"}</button>
          </div>
        </>
      ) : (
        <div className="iv-feedback">
          <div className="iv-score"><Stars score={current.feedback.score} /><b>{current.feedback.score}/5</b><span>{current.feedback.verdict}</span></div>
          <div className="iv-cols">
            {current.feedback.strengths.length > 0 && <div><h3>What worked</h3><ul>{current.feedback.strengths.map((s) => <li key={s}>{s}</li>)}</ul></div>}
            {current.feedback.improve.length > 0 && <div><h3>To improve</h3><ul>{current.feedback.improve.map((s) => <li key={s}>{s}</li>)}</ul></div>}
          </div>
          {current.feedback.betterAnswer && <div className="iv-better"><h3>A stronger answer</h3><p>{current.feedback.betterAnswer}</p></div>}
          {current.feedback.followUp && <p className="muted small">They might follow up with: <i>{current.feedback.followUp}</i></p>}
          <div className="iv-row"><button type="button" className="btn btn-primary" onClick={next}>{i + 1 < questions.length ? "Next question →" : "See summary"}</button></div>
        </div>
      )}
    </div>
  );
}

function Stars({ score }: { score: number }) {
  return <span className="iv-stars" aria-label={`${score} out of 5`}>{[1, 2, 3, 4, 5].map((n) => <span key={n} className={n <= score ? "on" : ""}>★</span>)}</span>;
}

// ---- tabs ----
function MockInterview() {
  const [kind, setKind] = useState("mixed");
  const [count, setCount] = useState(5);
  const [session, setSession] = useState<{ label: string; questions: PracticeQuestion[]; context: PracticeContext } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function start(what: PracticeFor, label: string) {
    setBusy(label);
    setError(null);
    try {
      const r = await practiceQuestions(what, { kind, count });
      setSession({ label, ...r });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  if (session) return <Session {...session} onDone={() => setSession(null)} />;
  return (
    <>
      <div className="iv-options">
        <label>Questions
          <select className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="mixed">Technical and behavioral</option><option value="technical">Technical only</option><option value="behavioral">Behavioral only</option>
          </select>
        </label>
        <label>How many
          <select className="select" value={count} onChange={(e) => setCount(Number(e.target.value))}>{[3, 5, 8].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
      </div>
      {error && <div className="error">{error}</div>}
      {busy ? <div className="state">Preparing questions for {busy}…</div> : <JobPicker allowRole cta="Start" onPick={start} />}
      <p className="muted small">Questions come from the job (or role) and your resume. Each answer gets a score out of 5 and specific feedback. It never invents experience for you.</p>
    </>
  );
}

function SkillPractice() {
  const [mine, setMine] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  const [difficulty, setDifficulty] = useState("medium");
  const [session, setSession] = useState<{ label: string; questions: PracticeQuestion[]; context: PracticeContext } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { resumeSkills().then(setMine).catch(() => setMine([])); }, []);
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length < 6 ? [...p, s] : p));
  function add() {
    const s = extra.trim();
    if (s && !picked.includes(s) && picked.length < 6) setPicked([...picked, s]);
    setExtra("");
  }
  async function start() {
    setBusy(true);
    setError(null);
    try {
      const r = await practiceQuestions({ skills: picked }, { kind: "technical", count: 5, difficulty });
      setSession({ label: picked.join(", "), ...r });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (session) return <Session {...session} onDone={() => setSession(null)} />;
  return (
    <div className="tailor-card">
      <h3 className="iv-h3">Pick up to 6 skills</h3>
      {mine.length > 0 && <p className="muted small">From your resume:</p>}
      <div className="iv-chips">
        {[...new Set([...mine, ...picked])].map((s) => (
          <button key={s} type="button" className={picked.includes(s) ? "iv-chip on" : "iv-chip"} aria-pressed={picked.includes(s)} onClick={() => toggle(s)}>{s}</button>
        ))}
      </div>
      <form className="iv-row" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="tailor-search" value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="Add any skill, e.g. system design, Kafka, data structures" aria-label="Add a skill" />
        <button type="submit" className="btn" disabled={!extra.trim()}>Add</button>
      </form>
      <div className="iv-row">
        <label className="iv-inline">Difficulty
          <select className="select" value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>
            <option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
        </label>
        <button type="button" className="btn btn-primary" onClick={start} disabled={!picked.length || busy}>{busy ? "Preparing questions…" : `Practise ${picked.length ? picked.length : ""} skill${picked.length === 1 ? "" : "s"}`}</button>
      </div>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

function PrepSheet() {
  const [prep, setPrep] = useState<{ label: string; prep: Prep } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function make(what: PracticeFor, label: string) {
    setBusy(label);
    setError(null);
    try {
      setPrep({ label, prep: await prepForJob(what) });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  }
  if (prep) {
    return (
      <div className="prep">
        <div className="prep-top no-print">
          <button type="button" className="btn" onClick={() => setPrep(null)}>← Another job</button>
          <button type="button" className="btn" onClick={() => window.print()}>Print</button>
        </div>
        <header className="prep-head"><span className="prep-kicker">Prep sheet</span><h1>{prep.label}</h1>{prep.prep.role && <p className="prep-role">{prep.prep.role}</p>}</header>
        <PrepView prep={prep.prep} />
      </div>
    );
  }
  return (
    <>
      {error && <div className="error">{error}</div>}
      {busy ? <div className="state">Making the prep sheet for {busy}… (about 20 seconds)</div> : <JobPicker cta="Make prep sheet" onPick={make} />}
      <p className="muted small">For an application at the Interview stage, the prep is saved on the Applications page (Prepare button).</p>
    </>
  );
}
