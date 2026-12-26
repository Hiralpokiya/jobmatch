// Profile page: the answers the JobMatch Autofill extension types into application forms.
// "Fill from my resume" copies what it can find (email, phone, LinkedIn, GitHub) from your active resume.
import { useEffect, useState, type FormEvent } from "react";
import { fetchProfile, fetchResumeById, fetchResumes, saveProfile } from "../api";
import type { Profile } from "../types";

type Key = keyof Profile;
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
    ],
  },
];

export function ProfilePage() {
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
          Gender, race, veteran and disability questions are never filled for you.
        </p>
      </fieldset>

      <fieldset className="profile-card">
        <legend>Install the extension</legend>
        <ol className="profile-steps">
          <li>In Chrome, open <code>chrome://extensions</code> and turn on <b>Developer mode</b> (top right).</li>
          <li>Click <b>Load unpacked</b> and choose the <code>jobmatch/extension</code> folder.</li>
          <li>Pin <b>JobMatch Autofill</b> from the puzzle-piece menu.</li>
          <li>On a job application, click the extension, then <b>Autofill this page</b>. Keep the JobMatch server running.</li>
        </ol>
      </fieldset>
    </form>
  );
}
