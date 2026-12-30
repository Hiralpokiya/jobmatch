import type { Application, ConfirmedSkill, Connection, JobFull, Profile, FilterOptions, JobsPage, KeywordReport, TailorResult, Match, MatchesResponse, Resume, ResumeStatus, ResumeSummary, ScoreResult, Status, InboxResponse, SyncResult, Sort, Prep, PracticeQuestion, PracticeContext, AnswerFeedback, WorkEntry, AtsReport, BulletSuggestion } from "./types";

// Calls our Express API. "/api/..." is forwarded to port 4000 by Vite (see vite.config.ts).
// Your filter choices as URL params: ?levels=entry,mid&countries=United States&posted=168 ...
export function filterParams(f: FilterOptions): Record<string, string> {
  return {
    levels: f.levels.join(","),
    countries: f.countries.join(","),
    workTypes: f.workTypes.join(","),
    posted: f.postedWithinHours === null ? "" : String(f.postedWithinHours),
    roles: f.roles.join(","),
    roleMode: f.roleMode,
    off: f.off.join(","),
  };
}

// One page of jobs (10 by default), filtered and sorted on the server.
export async function fetchMatches(refresh = false, filters?: FilterOptions, page = 1, sort: Sort = "strongNew", pageSize = 10): Promise<MatchesResponse> {
  const params = new URLSearchParams(filters ? filterParams(filters) : {});
  if (refresh) params.set("refresh", "1");
  params.set("page", String(page));
  params.set("pageSize", String(pageSize));
  params.set("sort", sort);
  const res = await fetch(`/api/matches?${params}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Server returned ${res.status}`);
  }
  return res.json();
}

// Sends one pasted job to the server and gets back filters + match score.
export async function scoreJob(job: { title: string; description: string; location: string }): Promise<ScoreResult> {
  const res = await fetch("/api/score", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(job),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
  return body;
}

// Is a resume uploaded yet?
export async function fetchResumeStatus(): Promise<ResumeStatus> {
  const res = await fetch("/api/resume");
  return res.json();
}

// Uploads a resume file (PDF or .txt). The server extracts its text and saves it.
export async function uploadResume(file: File): Promise<{ characters: number; preview: string }> {
  const res = await fetch("/api/resume", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "X-Filename": file.name },
    body: file,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
  return body;
}

// Removes the saved resume. Matches go back to unscored until a new one is uploaded.
export async function deleteResume(): Promise<void> {
  const res = await fetch("/api/resume", { method: "DELETE" });
  if (!res.ok) throw new Error(`Server returned ${res.status}`);
}

// ---- Applications tracker ----

// Every fetch below checks res.ok: fetch only throws on network errors, NOT on 400/404/500.
async function json<T>(res: Response): Promise<T> {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
  return body as T;
}

export async function fetchApplications(): Promise<Application[]> {
  return json(await fetch("/api/applications"));
}

// Saves a job from the matches list. Match ids look like "greenhouse:12345".
export async function saveApplication(match: Match, status: Status = "saved", referralContact?: string): Promise<Application> {
  const [source, externalId] = match.id.split(":");
  const res = await fetch("/api/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ company: match.company, title: match.title, url: match.url, source, externalId, status, referralContact }),
  });
  return json(res);
}

// A job you found somewhere else (not on the Matches page).
export async function addApplication(input: { company: string; title: string; url: string; status: Status; notes?: string }): Promise<Application> {
  const res = await fetch("/api/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...input, source: "manual" }),
  });
  return json(res);
}

export async function moveApplication(id: number, status: Status): Promise<Application> {
  const res = await fetch(`/api/applications/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });
  return json(res);
}

// ---- Resume library ----

export async function fetchResumes(): Promise<ResumeSummary[]> {
  return json(await fetch("/api/resumes"));
}

export async function fetchResumeById(id: number): Promise<Resume> {
  return json(await fetch(`/api/resumes/${id}`));
}

// name = the role it's for, e.g. "Data engineer". Headers must be plain ASCII, so encode it.
export async function addResume(file: File, name: string): Promise<Resume> {
  const res = await fetch("/api/resumes", {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "X-Filename": encodeURIComponent(file.name),
      "X-Resume-Name": encodeURIComponent(name),
    },
    body: file,
  });
  return json(res);
}

export async function saveResume(id: number, name: string, content: string): Promise<Resume> {
  const res = await fetch(`/api/resumes/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, content }),
  });
  return json(res);
}

export async function activateResume(id: number): Promise<Resume> {
  return json(await fetch(`/api/resumes/${id}/activate`, { method: "POST" }));
}

export async function removeResume(id: number): Promise<void> {
  await json(await fetch(`/api/resumes/${id}`, { method: "DELETE" }));
}

// ---- Whole funnel ----
export async function fetchJobs(stage: "all" | "passed", q: string, page: number, filters: FilterOptions): Promise<JobsPage> {
  const params = new URLSearchParams({ stage, q, page: String(page), ...filterParams(filters) }); // encodes spaces etc. safely
  return json(await fetch(`/api/jobs?${params}`));
}

// ---- Resume match, tailoring, referrals ----
const jobPath = (id: string) => `/api/jobs/${encodeURIComponent(id)}`; // ids look like "greenhouse:123"

export async function fetchKeywords(jobId: string): Promise<KeywordReport> {
  return json(await fetch(`${jobPath(jobId)}/keywords`));
}

// confirmed = missing keywords you ticked as "I've used this" (only these may be added).
export async function tailorJob(jobId: string, confirmed: ConfirmedSkill[] = []): Promise<TailorResult> {
  const res = await fetch(`${jobPath(jobId)}/tailor`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ confirmed }),
  });
  return json(res);
}

// forJob links a tailored version to its job, so the extension attaches it on that job's application.
export async function saveResumeText(name: string, content: string, forJob?: string): Promise<Resume> {
  const res = await fetch("/api/resumes/text", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, content, forJob }),
  });
  return json(res);
}

export async function fetchConnectionsSummary(): Promise<{ count: number; importedAt: string | null }> {
  return json(await fetch("/api/connections"));
}

export async function importConnections(file: File): Promise<{ imported: number }> {
  return json(await fetch("/api/connections", { method: "POST", headers: { "Content-Type": "text/csv" }, body: file }));
}

export async function fetchReferrals(company: string): Promise<{ company: string; connections: Connection[] }> {
  return json(await fetch(`/api/referrals?${new URLSearchParams({ company })}`));
}

export async function fetchJob(jobId: string): Promise<JobFull> {
  return json(await fetch(jobPath(jobId)));
}

// ---- Autofill profile ----
export async function fetchProfile(): Promise<Profile> {
  return json(await fetch("/api/profile"));
}

export async function saveProfile(profile: Profile): Promise<Profile> {
  const res = await fetch("/api/profile", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(profile),
  });
  return json(res);
}

// ---- Inbox (Gmail, read-only) ----

export const fetchInbox = async (): Promise<InboxResponse> => json(await fetch("/api/inbox"));
export const syncInbox = async (): Promise<SyncResult> => json(await fetch("/api/inbox/sync", { method: "POST" }));
export const markEmailRead = async (id: number): Promise<void> => { await json(await fetch(`/api/inbox/${id}/read`, { method: "POST" })); };
export const markAllEmailsRead = async (): Promise<void> => { await json(await fetch("/api/inbox/read-all", { method: "POST" })); };
export const undoEmailChange = async (id: number): Promise<{ application: Application }> => json(await fetch(`/api/inbox/${id}/undo`, { method: "POST" }));
export const disconnectGmail = async (): Promise<void> => { await json(await fetch("/api/gmail", { method: "DELETE" })); };

// Deletes your account and all your data. You type your email to confirm.
export async function deleteAccount(email: string): Promise<void> {
  await json(await fetch("/api/account", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) }));
}

// Your saved job-list filters and sort order (kept on your account, same on every device).
export async function fetchSettings(): Promise<{ filters: FilterOptions | null; sort: Sort | null; onboarded?: boolean }> {
  return json(await fetch("/api/settings"));
}
export async function saveSettings(filters: FilterOptions, sort: Sort): Promise<void> {
  await json(await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filters, sort }) }));
}

// Setup after sign-up
export async function markOnboarded(done = true): Promise<void> {
  await json(await fetch("/api/settings/onboarded", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ done }) }));
}
export async function workHistoryFromResume(): Promise<WorkEntry[]> {
  const res = await fetch("/api/profile/work-history/from-resume", { method: "POST" });
  return ((await json(res)) as { workHistory: WorkEntry[] }).workHistory;
}
export async function fetchProfileSuggestions(): Promise<Profile> {
  return json(await fetch("/api/profile/suggestions"));
}
export async function fetchActiveResumeName(): Promise<string | null> {
  const list = (await json(await fetch("/api/resumes"))) as { name: string; isActive: boolean }[];
  return list.find((r) => r.isActive)?.name ?? null;
}

// Cheap check for new mail (unread count + newest email id), asked every minute.
export async function fetchInboxStatus(): Promise<{ unread: number; lastSyncAt: string | null; latestId: number | null }> {
  return json(await fetch("/api/inbox/status"));
}

// The full email, fetched from Gmail when you open it (shown, never stored).
export interface FullEmail {
  from: string; to: string; date: string; subject: string;
  html: string | null; text: string | null; attachments: string[]; gmailLink: string;
}
export async function fetchEmailMessage(id: number): Promise<FullEmail> {
  return json(await fetch(`/api/inbox/${id}/message`));
}

// Daily "new matches" email
export interface DigestSettings { enabled: boolean; hour: number; timeZone: string; sentAt: string | null; available: boolean; to: string }
export async function fetchDigest(): Promise<DigestSettings> {
  return json(await fetch("/api/digest"));
}
export async function saveDigest(s: { enabled: boolean; hour: number; timeZone: string }): Promise<DigestSettings> {
  return json(await fetch("/api/digest", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(s) }));
}

// Interview prep: null = not made yet
export async function fetchPrep(applicationId: number): Promise<Prep | null> {
  const res = await fetch(`/api/applications/${applicationId}/prep`);
  if (res.status === 404) return null;
  return json(res);
}
export async function makePrep(applicationId: number): Promise<Prep> {
  return json(await fetch(`/api/applications/${applicationId}/prep`, { method: "POST" }));
}

// Tailoring for a job JobMatch collected (id) or one you pasted (description).
export interface TailorTarget { id?: string; title: string; company: string; description?: string }
export async function fetchKeywordsFor(t: TailorTarget): Promise<KeywordReport & { ai?: boolean }> {
  if (t.id) return fetchKeywords(t.id);
  return json(await fetch("/api/tailor/keywords", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: t.title, company: t.company, description: t.description }) }));
}
export async function tailorFor(t: TailorTarget, confirmed: ConfirmedSkill[]): Promise<TailorResult> {
  if (t.id) return tailorJob(t.id, confirmed);
  return json(await fetch("/api/tailor", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: t.title, company: t.company, description: t.description, confirmed }) }));
}
// ATS check and stronger bullets, for resume text (omit text: your active resume) against a job.
const targetBody = (t: TailorTarget, text?: string) => JSON.stringify({ ...(t.id ? { jobId: t.id } : { title: t.title, company: t.company, description: t.description }), text });
export async function atsCheckFor(t: TailorTarget, text?: string): Promise<AtsReport> {
  return json(await fetch("/api/ats", { method: "POST", headers: { "Content-Type": "application/json" }, body: targetBody(t, text) }));
}
export async function bulletsFor(t: TailorTarget, text: string): Promise<{ suggestions: BulletSuggestion[]; dropped: number }> {
  return json(await fetch("/api/bullets", { method: "POST", headers: { "Content-Type": "application/json" }, body: targetBody(t, text) }));
}
// Versions tailored for a job (hidden from the Resumes page)
export async function fetchTailoredResumes(): Promise<ResumeSummary[]> {
  return json(await fetch("/api/resumes?tailored=1"));
}

// Interview practice. What to practise for: a job ({ jobId }), a pasted one ({ title, company, description }),
// a role ({ title }), or skills ({ skills }).
export interface PracticeFor { jobId?: string; title?: string; company?: string; description?: string; skills?: string[] }
const postJson = async <T,>(url: string, body: unknown): Promise<T> =>
  json(await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
export const practiceQuestions = (what: PracticeFor, opts: { kind?: string; count?: number; difficulty?: string }) =>
  postJson<{ questions: PracticeQuestion[]; context: PracticeContext }>("/api/interview/questions", { ...what, ...opts });
export const gradePractice = (question: string, answer: string, context: PracticeContext) =>
  postJson<AnswerFeedback>("/api/interview/grade", { question, answer, context });
export const prepForJob = (what: PracticeFor) => postJson<Prep>("/api/interview/prep", what);
export async function resumeSkills(): Promise<string[]> {
  return (await json<{ resume: string[] }>(await fetch("/api/interview/skills"))).resume;
}
