// Setup after sign-up, 3 short steps (each can be skipped):
//   1. What you're looking for  -> becomes your saved job filters
//   2. Your resume              -> used for match scores, and to prefill step 3
//   3. Your autofill profile    -> what the Chrome extension types into application forms
// "Save & continue" then opens Jobs with those filters already set.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { addResume, fetchActiveResumeName, fetchProfile, fetchProfileSuggestions, markOnboarded, saveProfile, saveSettings } from "../api";
import { ANY_RULES, DEFAULT_FILTERS, type FilterOptions, type Level, type Profile, type WorkType } from "../types";
type TextKey = Exclude<keyof Profile, "workHistory">;
import type { AuthUser } from "./AuthGate";

const ROLE_CHOICES = ["Software Engineering", "Data Engineering & Analytics", "Data Science & ML", "Design (UX/UI)", "Product Management", "Security", "IT Operations"];
const LEVEL_CHOICES: { value: Level; label: string; hint: string }[] = [
  { value: "internship", label: "Internship", hint: "Intern and co-op" },
  { value: "entry", label: "Entry level", hint: "New grad, junior, 0-2 years" },
  { value: "mid", label: "Mid level", hint: "2-5 years" },
  { value: "experienced", label: "Experienced", hint: "Senior and above" },
];
const COUNTRY_CHOICES = ["United States", "Canada", "United Kingdom", "India", "Germany"];
const WORK_CHOICES: { value: WorkType; label: string }[] = [
  { value: "remote", label: "Remote" }, { value: "hybrid", label: "Hybrid" }, { value: "onsite", label: "On-site" },
];

interface Wants {
  roles: string[];
  levels: Level[];
  countries: string[];  // empty = anywhere
  workTypes: WorkType[];
  sponsorship: "yes" | "no" | "";
}

// Your answers -> job filters. Nothing picked in a group = "Any" for that filter.
export function filtersFromWants(w: Wants): FilterOptions {
  const off = new Set(ANY_RULES);
  const f: FilterOptions = { ...DEFAULT_FILTERS };
  if (w.roles.length) { f.roles = w.roles; f.roleMode = "show"; off.delete("role"); }
  if (w.levels.length) { f.levels = w.levels; off.delete("level"); }
  if (w.countries.length) {
    // Postings that only say "Remote" have no country: keep them when remote work is OK.
    f.countries = [...w.countries, ...(w.workTypes.length === 0 || w.workTypes.includes("remote") ? ["Not listed"] : [])];
    off.delete("location");
  }
  if (w.workTypes.length && w.workTypes.length < 3) { f.workTypes = w.workTypes; off.delete("worktype"); }
  if (w.sponsorship === "yes") { off.delete("sponsorship"); off.delete("clearance"); }
  f.off = [...off];
  return f;
}

const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

interface Props {
  user: AuthUser;
  onDone: (filters: FilterOptions | null) => void; // null = skipped (keep showing every job)
}

export function Onboarding({ user, onDone }: Props) {
  const [step, setStep] = useState(1);
  const [wants, setWants] = useState<Wants>({ roles: [], levels: [], countries: [], workTypes: [], sponsorship: "" });
  const [resumeName, setResumeName] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile>({});
  const [fromResume, setFromResume] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const top = useRef<HTMLDivElement>(null);

  useEffect(() => { void fetchActiveResumeName().then(setResumeName).catch(() => {}); }, []);
  useEffect(() => { top.current?.scrollIntoView({ block: "start" }); setError(null); }, [step]);

  // Step 3 opens with your saved profile, plus anything read from your resume that's still empty.
  useEffect(() => {
    if (step !== 3) return;
    void Promise.all([fetchProfile().catch(() => ({} as Profile)), fetchProfileSuggestions().catch(() => ({} as Profile))]).then(([saved, guess]) => {
      const filled = new Set<string>();
      const merged: Profile = { email: user.email, ...saved };
      for (const [k, v] of Object.entries(guess)) {
        if (typeof v === "string" && v && !saved[k as TextKey]) { merged[k as TextKey] = v; filled.add(k); }
      }
      if (wants.sponsorship) merged.needsSponsorship = wants.sponsorship === "yes" ? "Yes" : "No";
      if (!merged.firstName && user.name) [merged.firstName, merged.lastName] = [user.name.split(" ")[0], user.name.split(" ").slice(1).join(" ")];
      setProfile(merged);
      setFromResume(filled);
    });
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  async function skipAll() {
    setBusy(true);
    await markOnboarded().catch(() => {});
    onDone(null);
  }

  async function uploadResume(file: File) {
    setBusy(true);
    setError(null);
    try {
      const r = await addResume(file, wants.roles[0]?.replace(/ &.*| \(.*/, "") || "Main");
      setResumeName(r.name);
      setStep(3);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function finish(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const filters = filtersFromWants(wants);
      await saveProfile(profile);
      await saveSettings(filters, "strongNew");
      await markOnboarded();
      onDone(filters);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  const set = (k: TextKey, v: string) => {
    setProfile((p) => ({ ...p, [k]: v }));
    setFromResume((s) => { const n = new Set(s); n.delete(k); return n; });
  };
  const field = (k: TextKey, label: string, opts: { type?: string; placeholder?: string; autoComplete?: string } = {}) => (
    <label className="field">
      <span>{label}{fromResume.has(k) && <span className="from-resume">from your resume</span>}</span>
      <input type={opts.type ?? "text"} value={profile[k] ?? ""} placeholder={opts.placeholder} autoComplete={opts.autoComplete} onChange={(e) => set(k, e.target.value)} />
    </label>
  );
  const chip = (on: boolean, label: string, onClick: () => void, hint?: string) => (
    <button key={label} type="button" className={`ob-chip${on ? " on" : ""}`} aria-pressed={on} onClick={onClick} title={hint}>
      {label}{hint && <small>{hint}</small>}
    </button>
  );

  return (
    <main className="onboarding">
      <div className="ob-card" ref={top}>
        <div className="ob-top">
          <span className="muted">Step {step} of 3</span>
          <button type="button" className="link-quiet" onClick={() => void skipAll()} disabled={busy}>Skip setup</button>
        </div>
        <div className="ob-progress" aria-hidden="true"><span style={{ width: `${(step / 3) * 100}%` }} /></div>

        {step === 1 && (
          <section aria-labelledby="ob1">
            <h1 id="ob1">What are you looking for?</h1>
            <p className="muted">Pick what fits. This sets your job filters, and you can change them anytime on the Jobs page.</p>
            <h2>Roles</h2>
            <div className="ob-chips">{ROLE_CHOICES.map((r) => chip(wants.roles.includes(r), r, () => setWants((w) => ({ ...w, roles: toggle(w.roles, r) }))))}</div>
            <h2>Experience level</h2>
            <div className="ob-chips">{LEVEL_CHOICES.map((l) => chip(wants.levels.includes(l.value), l.label, () => setWants((w) => ({ ...w, levels: toggle(w.levels, l.value) })), l.hint))}</div>
            <h2>Where</h2>
            <div className="ob-chips">
              {COUNTRY_CHOICES.map((c) => chip(wants.countries.includes(c), c, () => setWants((w) => ({ ...w, countries: toggle(w.countries, c) }))))}
              {chip(wants.countries.length === 0, "Anywhere", () => setWants((w) => ({ ...w, countries: [] })))}
            </div>
            <h2>Work type</h2>
            <div className="ob-chips">{WORK_CHOICES.map((t) => chip(wants.workTypes.includes(t.value), t.label, () => setWants((w) => ({ ...w, workTypes: toggle(w.workTypes, t.value) }))))}</div>
            <h2>Do you need visa sponsorship?</h2>
            <div className="ob-chips">
              {chip(wants.sponsorship === "yes", "Yes, I need sponsorship", () => setWants((w) => ({ ...w, sponsorship: "yes" })), "Hides jobs that say they can't sponsor or need citizenship/clearance")}
              {chip(wants.sponsorship === "no", "No", () => setWants((w) => ({ ...w, sponsorship: "no" })))}
            </div>
            <div className="ob-actions">
              <button type="button" className="btn btn-primary" onClick={() => setStep(2)}>Continue</button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="ob2">
            <h1 id="ob2">Add your resume</h1>
            <p className="muted">Used to score how well each job fits you, and to fill in your profile on the next step. PDF or .txt.</p>
            {resumeName && <p className="result ok">Using <b>{resumeName}</b>. Upload another, or continue.</p>}
            <label className={`ob-drop${busy ? " busy" : ""}`}>
              <input type="file" accept=".pdf,.txt" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadResume(f); }} />
              <b>{busy ? "Reading your resume…" : "Choose a file"}</b>
              <span className="muted">PDF or .txt, up to 5 MB</span>
            </label>
            {error && <p className="result blocked" role="alert">{error}</p>}
            <div className="ob-actions">
              <button type="button" className="btn" onClick={() => setStep(1)} disabled={busy}>Back</button>
              <button type="button" className={resumeName ? "btn btn-primary" : "btn"} onClick={() => setStep(3)} disabled={busy}>{resumeName ? "Continue" : "Skip for now"}</button>
            </div>
          </section>
        )}

        {step === 3 && (
          <form aria-labelledby="ob3" onSubmit={(e) => void finish(e)}>
            <h1 id="ob3">Your autofill profile</h1>
            <p className="muted">The JobMatch Chrome extension types these into application forms; you always review and submit yourself. Check anything filled from your resume.</p>
            <div className="fields-row">{field("firstName", "First name", { autoComplete: "given-name" })}{field("lastName", "Last name", { autoComplete: "family-name" })}</div>
            <div className="fields-row">{field("email", "Email", { type: "email", autoComplete: "email" })}{field("phone", "Phone", { type: "tel", autoComplete: "tel" })}</div>
            <div className="fields-row">{field("city", "City", { placeholder: "e.g. Fullerton, CA" })}{field("linkedin", "LinkedIn", { placeholder: "https://linkedin.com/in/…" })}</div>
            <div className="fields-row">{field("github", "GitHub", { placeholder: "https://github.com/…" })}{field("portfolio", "Portfolio", { placeholder: "https://…" })}</div>
            <div className="fields-row">{field("school", "School")}{field("degree", "Degree", { placeholder: "e.g. M.S." })}</div>
            <div className="fields-row">{field("major", "Major")}{field("gradDate", "Graduation", { placeholder: "e.g. May 2026" })}</div>
            <div className="fields-row">
              <label className="field">
                <span>Authorized to work in the US?</span>
                <select className="select" value={profile.authorizedToWork ?? ""} onChange={(e) => set("authorizedToWork", e.target.value)}>
                  <option value="">Leave for me</option><option value="Yes">Yes</option><option value="No">No</option>
                </select>
              </label>
              <label className="field">
                <span>Need visa sponsorship?</span>
                <select className="select" value={profile.needsSponsorship ?? ""} onChange={(e) => set("needsSponsorship", e.target.value)}>
                  <option value="">Leave for me</option><option value="Yes">Yes</option><option value="No">No</option>
                </select>
              </label>
            </div>
            <p className="muted small">Voluntary questions (veteran, disability) are on Profile &amp; autofill, and gender/race are always left for you.</p>
            {error && <p className="result blocked" role="alert">{error}</p>}
            <div className="ob-actions">
              <button type="button" className="btn" onClick={() => setStep(2)} disabled={busy}>Back</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Saving…" : "Save & continue"}</button>
            </div>
          </form>
        )}
      </div>
    </main>
  );
}
