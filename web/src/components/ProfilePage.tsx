// Profile page: the answers the JobMatch Autofill extension types into application forms.
// "Fill from my resume" copies what it can find (email, phone, LinkedIn, GitHub) from your active resume.
import { useEffect, useState, type FormEvent } from "react";
import { deleteAccount, fetchProfile, fetchResumeById, fetchResumes, saveProfile } from "../api";
import type { Profile } from "../types";
import { DailyEmail } from "./DailyEmail";
import { WorkHistory } from "./WorkHistory";

type Key = Exclude<keyof Profile, "workHistory">;
const SECTIONS: { title: string; fields: { key: Key; label: string; type?: string; placeholder?: string }[] }[] = [
  {
    title: "Contact",
    fields: [
      { key: "firstName", label: "First name" },
      { key: "lastName", label: "Last name" },
      { key: "email", label: "Email", type: "email" },
      { key: "phone", label: "Phone", type: "tel" },
      { key: "city", label: "City", placeholder: "e.g. Fullerton, CA" },
    ],
  },
  {
    title: "Links",
    fields: [
      { key: "linkedin", label: "LinkedIn URL", type: "url", placeholder: "https://linkedin.com/in/…" },
      { key: "github", label: "GitHub URL", type: "url", placeholder: "https://github.com/…" },
      { key: "portfolio", label: "Portfolio / website", type: "url" },
    ],
  },
  {
    title: "Education",
    fields: [
      { key: "school", label: "School" },
      { key: "degree", label: "Degree", placeholder: "e.g. Master of Science" },
      { key: "major", label: "Major", placeholder: "e.g. Computer Science" },
      { key: "gradDate", label: "Graduation date", placeholder: "e.g. May 2026" },
    ],
  },
  {
    title: "Current job",
    fields: [
      { key: "currentCompany", label: "Current company" },
      { key: "currentTitle", label: "Current title" },
      { key: "yearsExperience", label: "Years of work experience", placeholder: "e.g. 1.5" },
    ],
  },
];

export function ProfilePage({ onRedoSetup }: { onRedoSetup?: () => void }) {
  const [profile, setProfile] = useState<Profile>({});
  const [saved, setSaved] = useState<Profile>({});
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetchProfile()
      .then((p) => { setProfile(p); setSaved(p); })
      .catch((err) => setError(`${(err as Error).message}. Is the database running, and did you create the profile table?`));
  }, []);

  const set = (key: Key, value: string) => setProfile((p) => ({ ...p, [key]: value }));
  const dirty = JSON.stringify(profile) !== JSON.stringify(saved);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    setError(null);
    try {
      const p = await saveProfile(profile);
      setProfile(p);
      setSaved(p);
      setMessage("Saved. The extension uses these answers next time you click Autofill.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Copies contact details from the resume used for matching (only fills empty boxes).
  async function fromResume() {
    setMessage(null);
    try {
      const active = (await fetchResumes()).find((r) => r.isActive);
      if (!active) return setMessage("Pick a resume on the Resumes page first.");
      const text = (await fetchResumeById(active.id)).content;
      const found: Profile = {};
      const [first, ...rest] = (text.split("\n")[0] ?? "").trim().split(/\s+/);
      const cap = (w: string) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "");
      if (first) { found.firstName = cap(first); found.lastName = rest.map(cap).join(" "); }
      found.email = text.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0];
      found.phone = text.match(/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/)?.[0];
      const li = text.match(/linkedin\.com\/in\/[\w-]+/i)?.[0];
      const gh = text.match(/github\.com\/[\w-]+/i)?.[0];
      if (li) found.linkedin = `https://www.${li}`;
      if (gh) found.github = `https://${gh}`;
      let added = 0;
      setProfile((p) => {
        const next = { ...p };
        for (const [k, v] of Object.entries(found) as [Key, string | undefined][]) {
          if (v && !next[k]) { next[k] = v; added++; }
        }
        return next;
      });
      setMessage(added ? "Filled the empty boxes from your resume. Check them, then click Save." : "Nothing new found in your resume.");
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <form className="profile" onSubmit={handleSave}>
      {error && <div className="error">{error}</div>}
      {message && <div className="result ok" role="status">{message}</div>}

      <div className="profile-bar">
        <button type="button" className="btn" onClick={fromResume}>Fill from my resume</button>
        <button type="submit" className="btn btn-primary" disabled={busy || !dirty}>{busy ? "Saving…" : dirty ? "Save profile" : "Saved"}</button>
      </div>

      {SECTIONS.map((section) => (
        <fieldset key={section.title} className="profile-card">
          <legend>{section.title}</legend>
          <div className="profile-grid">
            {section.fields.map((f) => (
              <label key={f.key} className="field">
                <span>{f.label}</span>
                <input type={f.type ?? "text"} value={profile[f.key] ?? ""} placeholder={f.placeholder} maxLength={300} onChange={(e) => set(f.key, e.target.value)} />
              </label>
            ))}
          </div>
        </fieldset>
      ))}

      <WorkHistory jobs={profile.workHistory ?? []} onChange={(workHistory) => setProfile((p) => ({ ...p, workHistory }))} />

      <fieldset className="profile-card">
        <legend>Work authorization</legend>
        <div className="profile-grid">
          <label className="field">
            <span>Are you authorized to work in the US?</span>
            <select className="select" value={profile.authorizedToWork ?? ""} onChange={(e) => set("authorizedToWork", e.target.value)}>
              <option value="">Leave for me</option><option>Yes</option><option>No</option>
            </select>
          </label>
          <label className="field">
            <span>Will you need visa sponsorship now or in the future?</span>
            <select className="select" value={profile.needsSponsorship ?? ""} onChange={(e) => set("needsSponsorship", e.target.value)}>
              <option value="">Leave for me</option><option>Yes</option><option>No</option>
            </select>
          </label>
          <label className="field">
            <span>"How did you hear about us?"</span>
            <input value={profile.howHeard ?? ""} placeholder="e.g. Company website" maxLength={300} onChange={(e) => set("howHeard", e.target.value)} />
          </label>
        </div>
        <p className="muted assist-note">
          Answer these truthfully. Forms ask them in different ways, so the extension only fills them when it's sure; check them before you submit.
          Self-identification questions are handled in their own section below.
        </p>
      </fieldset>

      <fieldset className="profile-card">
        <legend>Voluntary self-identification</legend>
        <p className="muted assist-note">
          Optional. US employers ask these for equal-opportunity reporting, and answering never affects hiring decisions by law.
          Pick an answer only if you want the extension to fill it; "Leave for me" means it always skips the question.
          Stored only in your local JobMatch database.
        </p>
        <div className="profile-grid">
          <label className="field">
            <span>Veteran status</span>
            <select className="select" value={profile.veteranStatus ?? ""} onChange={(e) => set("veteranStatus", e.target.value)}>
              <option value="">Leave for me</option>
              <option value="No">I am not a protected veteran</option>
              <option value="Yes">I identify as a protected veteran</option>
              <option value="Decline">I don't wish to answer</option>
            </select>
          </label>
          <label className="field">
            <span>Disability status</span>
            <select className="select" value={profile.disabilityStatus ?? ""} onChange={(e) => set("disabilityStatus", e.target.value)}>
              <option value="">Leave for me</option>
              <option value="No">No, I don't have a disability</option>
              <option value="Yes">Yes, I have a disability</option>
              <option value="Decline">I don't wish to answer</option>
            </select>
          </label>
        </div>
        <p className="muted assist-note">Gender and race/ethnicity questions are always left for you.</p>
      </fieldset>

      {/* Only needed once; folded away so it doesn't take space after you've installed it. */}
      <details className="profile-help">
        <summary>Haven't installed the autofill extension yet?</summary>
        <ol className="profile-steps">
          <li>In Chrome, open <code>chrome://extensions</code> and turn on <b>Developer mode</b>.</li>
          <li>Click <b>Load unpacked</b> and choose the <code>jobmatch/extension</code> folder.</li>
          <li>Pin <b>JobMatch Autofill</b> from the puzzle-piece menu.</li>
        </ol>
      </details>
      {onRedoSetup && (
        <section className="redo-setup">
          <div>
            <b>Setup</b>
            <p className="muted">Answer the 3 setup questions again: what you're looking for, your resume, and this profile.</p>
          </div>
          <button type="button" className="btn" onClick={onRedoSetup}>Redo setup</button>
        </section>
      )}
      {import.meta.env.VITE_DEMO !== "true" && <DailyEmail />}
      {import.meta.env.VITE_DEMO !== "true" && <DeleteAccount />}
    </form>
  );
}

// Danger zone: delete the account and everything in it. Typing your email confirms you mean it.
function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(email);
      window.location.href = "/"; // back to the sign-in page
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="danger-zone" aria-labelledby="delete-title">
      <h2 id="delete-title">Delete account</h2>
      <p className="muted">Deletes your account and everything in it right away: resumes, applications, profile answers, connections and saved emails. Gmail access is cancelled. This can't be undone.</p>
      {!open ? (
        <button type="button" className="btn btn-danger" onClick={() => setOpen(true)}>Delete my account…</button>
      ) : (
        <div className="danger-confirm">
          <label className="field">
            Type your account email to confirm
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" autoFocus />
          </label>
          {error && <p className="result blocked" role="alert">{error}</p>}
          <div className="actions">
            <button type="button" className="btn btn-danger" onClick={() => void remove()} disabled={busy || !email.trim()}>{busy ? "Deleting…" : "Delete everything"}</button>
            <button type="button" className="btn" onClick={() => { setOpen(false); setEmail(""); setError(null); }}>Cancel</button>
          </div>
        </div>
      )}
    </section>
  );
}
