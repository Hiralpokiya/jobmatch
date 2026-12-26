// "Referral" section in the job panel:
//   1. people you already know at this company (from your LinkedIn connections file)
//   2. search links that open LinkedIn in your browser (nothing is scraped)
//   3. a short referral note to copy and edit
//   4. "I asked them" moves the job to Referral asked in your tracker
import { useEffect, useRef, useState } from "react";
import { fetchConnectionsSummary, fetchReferrals, fetchResumeById, fetchResumes, importConnections, saveApplication, fetchApplications, moveApplication } from "../api";
import type { Connection, KeywordReport, Match } from "../types";

const SCHOOL_KEY = "jobmatch.school";
const readSchool = () => { try { return localStorage.getItem(SCHOOL_KEY) ?? ""; } catch { return ""; } };
const saveSchool = (v: string) => { try { localStorage.setItem(SCHOOL_KEY, v); } catch { /* private mode */ } };

const linkedInSearch = (keywords: string) =>
  `https://www.linkedin.com/search/results/people/?${new URLSearchParams({ keywords })}`;

function draftNote(match: Match, person: Connection | null, myName: string, report: KeywordReport | null) {
  const skills = report?.matched.slice(0, 4) ?? [];
  const hello = person ? `Hi ${person.firstName},` : "Hi [name],";
  const fit = skills.length
    ? `My background lines up with what the team uses: ${skills.join(", ")}.`
    : "I think my background is a good fit for the role.";
  return `${hello}

I hope you're doing well. I'm applying for the ${match.title} role at ${match.company}:
${match.url}

${fit} Would you be open to referring me, or pointing me to the right person? I'm happy to send my resume to make it easy.

Thank you,
${myName || "[your name]"}`;
}

export function ReferralBox({ match, report }: { match: Match; report: KeywordReport | null }) {
  const [summary, setSummary] = useState<{ count: number } | null>(null);
  const [people, setPeople] = useState<Connection[] | null>(null);
  const [picked, setPicked] = useState<Connection | null>(null);
  const [school, setSchool] = useState(readSchool);
  const [myName, setMyName] = useState("");
  const [note, setNote] = useState("");
  const [noteEdited, setNoteEdited] = useState(false);
  const [askedName, setAskedName] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Your name = first line of the resume used for matching.
  useEffect(() => {
    fetchResumes()
      .then((list) => list.find((r) => r.isActive))
      .then((active) => (active ? fetchResumeById(active.id) : null))
      .then((r) => setMyName(r?.content.split("\n")[0]?.trim() ?? ""))
      .catch(() => setMyName(""));
    fetchConnectionsSummary().then(setSummary).catch(() => setSummary(null));
  }, []);

  // People at this company, whenever the job changes.
  useEffect(() => {
    setPeople(null);
    setPicked(null);
    setNoteEdited(false);
    setMessage(null);
    setAskedName("");
    if (!summary?.count) return;
    fetchReferrals(match.company).then((r) => setPeople(r.connections)).catch((err) => setError((err as Error).message));
  }, [match.company, match.id, summary?.count]);

  // Keep the note in sync until you edit it yourself.
  useEffect(() => {
    if (!noteEdited) setNote(draftNote(match, picked, myName, report));
  }, [match, picked, myName, report, noteEdited]);

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      const { imported } = await importConnections(file);
      setSummary({ count: imported });
      setMessage(`Imported ${imported.toLocaleString()} connections.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function copyNote() {
    try {
      await navigator.clipboard.writeText(note);
      setMessage("Note copied. Paste it into a LinkedIn message.");
    } catch {
      setMessage("Couldn't copy. Select the text and press Cmd+C.");
    }
  }

  async function markAsked() {
    const who = (picked ? `${picked.firstName} ${picked.lastName}`.trim() : askedName.trim()).slice(0, 120);
    if (!who) return setMessage("Pick a person or type who you asked.");
    try {
      await saveApplication(match, "referral_asked", `${who} (${match.company})`);
      setMessage(`Saved: you asked ${who}. It's in Applications → Referral asked. Apply after they reply, or after 4 days.`);
    } catch (err) {
      // Already in the tracker: just move it to "Referral asked".
      const existing = (await fetchApplications().catch(() => [])).find((a) => a.url === match.url);
      if (existing) {
        await moveApplication(existing.id, "referral_asked");
        setMessage(`Moved to Referral asked. (It was already in your tracker.)`);
      } else setMessage((err as Error).message);
    }
  }

  const searches = [
    { label: `Software engineers at ${match.company}`, q: `${match.company} software engineer` },
    { label: `Recruiters at ${match.company}`, q: `${match.company} technical recruiter` },
    ...(school.trim() ? [{ label: `${school.trim()} alumni at ${match.company}`, q: `${match.company} ${school.trim()}` }] : []),
  ];

  return (
    <div className="assist">
      <h3>Referral</h3>
      <div className="notice">
        <strong>Referral first</strong>
        Many hiring systems can't record a referral after you apply. Message someone first, then apply after they reply or after 4 days.
      </div>

      {error && <p className="error">{error}</p>}

      {/* 1. People you know */}
      {summary === null ? null : summary.count === 0 ? (
        <div className="assist-box">
          <b>See who you know here</b>
          <span className="muted">
            On LinkedIn: Me → Settings &amp; Privacy → Data privacy → Get a copy of your data → Connections.
            LinkedIn emails you a file; upload <b>Connections.csv</b> here. It stays on your computer.
          </span>
          <button type="button" className="btn btn-small" onClick={() => fileInput.current?.click()}>Upload Connections.csv</button>
        </div>
      ) : people === null ? (
        <p className="muted assist-note">Looking through your {summary.count.toLocaleString()} connections…</p>
      ) : people.length === 0 ? (
        <p className="muted assist-note">None of your connections list {match.company} as their company. Try the searches below.</p>
      ) : (
        <div className="people" role="radiogroup" aria-label={`Your connections at ${match.company}`}>
          <span className="assist-note"><b>You know {people.length} {people.length === 1 ? "person" : "people"} here.</b> Pick one for the note:</span>
          {people.map((p) => {
            const key = `${p.firstName}-${p.lastName}-${p.url}`;
            const on = picked === p;
            return (
              <div key={key} className={`person${on ? " picked" : ""}`}>
                <button type="button" role="radio" aria-checked={on} className="person-pick" onClick={() => setPicked(on ? null : p)}>
                  <span className="dd-radio" aria-hidden="true" />
                  <span>
                    <b>{p.firstName} {p.lastName}</b>
                    <span className="muted">{p.position || "Position not listed"}</span>
                  </span>
                </button>
                {p.url && <a className="btn btn-small" href={p.url} target="_blank" rel="noreferrer">Profile</a>}
              </div>
            );
          })}
        </div>
      )}
      <input ref={fileInput} type="file" accept=".csv" hidden onChange={handleImport} />

      {/* 2. Search links */}
      <div className="assist-box">
        <b>Find someone on LinkedIn</b>
        <div className="link-list">
          {searches.map((s) => (
            <a key={s.label} href={linkedInSearch(s.q)} target="_blank" rel="noreferrer">{s.label} ↗</a>
          ))}
        </div>
        <label className="school">
          <span className="muted">Your school (for alumni search)</span>
          <input value={school} placeholder="e.g. Cal State Fullerton" onChange={(e) => { setSchool(e.target.value); saveSchool(e.target.value); }} />
        </label>
      </div>

      {/* 3. Note */}
      <label className="field">
        <span>Referral note (edit before sending)</span>
        <textarea className="note" value={note} onChange={(e) => { setNote(e.target.value); setNoteEdited(true); }} />
      </label>

      {/* 4. Tracker */}
      {!picked && (
        <label className="field">
          <span>Who did you ask?</span>
          <input value={askedName} onChange={(e) => setAskedName(e.target.value)} placeholder="Name" maxLength={120} />
        </label>
      )}
      <div className="editor-actions">
        <button type="button" className="btn" onClick={copyNote}>Copy note</button>
        <button type="button" className="btn btn-primary" onClick={markAsked}>
          {picked ? `I asked ${picked.firstName}` : "I asked them"}
        </button>
        {summary && summary.count > 0 && (
          <button type="button" className="chip-reset" onClick={() => fileInput.current?.click()}>Update connections file</button>
        )}
      </div>
      {message && <p className="muted assist-note" role="status">{message}</p>}
    </div>
  );
}
