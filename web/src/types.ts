// How well a job matches the resume, compared with today's other matches.
export type Fit = "strong" | "good" | "possible";

// Same shape the Express server sends from GET /api/matches.
export interface Match {
  id: string;
  company: string;
  title: string;
  location: string;
  locations: string[];                           // every city this job is posted in
  postings: { location: string; url: string }[]; // apply link per city
  remote: boolean;
  url: string;
  directUrl?: string; // the company's own posting, when url goes through Adzuna first
  postedAt: string | null;
  reasons: string[];
  level: "internship" | "entry" | "mid" | "experienced";
  workType: "remote" | "hybrid" | "onsite";
  minYears: number | null;
  role: string;
  score?: number;
  percentile?: number;  // 0-100: share of today's matches this job scores above
  similarity?: number;
  skills?: { matched: number; total: number; missing: string[]; found?: string[] }; // the job's known tools vs your resume (found = on it)
  fit?: Fit;
}

export interface MatchesResponse {
  funnel: { collected: number; passedLevelAndVisa: number; eligible: number };
  companies: number;
  searches?: number; // Adzuna searches run (0 when no keys)
  matches: Match[];
  errors: string[];
  scored: boolean;
  updatedAt: string;
  filters: FilterOptions;
  countryCounts: { name: string; count: number }[]; // every country in today's jobs
  roleCounts: { name: string; count: number }[];    // jobs per role category
  total?: number;          // jobs matching the filters (matches is one page of them)
  page?: number;
  pageSize?: number;
  pendingScores?: number;  // jobs still being scored in the background
  collecting?: boolean; // a collection is running on the server; the page checks back
  hiddenApplied?: number; // jobs left out because you already applied to them
  pendingLinks?: number;  // Adzuna links still being followed to the company's posting
}

export type Sort = "fit" | "strongNew" | "newest";

// Result of POST /api/score for one pasted job.
export interface ScoreResult {
  eligible: boolean;
  reasons: string[];
  minYears: number | null;
  score: number | null;
  fit?: Fit | null;
}

// GET /api/resume
export interface ResumeStatus {
  hasResume: boolean;
  filename: string | null;
  characters: number;
  uploadedAt: string | null;
}

// Applications tracker (same shape as the server's Application).
export const STATUSES = ["saved", "referral_asked", "applied", "interview", "offer", "rejected"] as const;
export type Status = (typeof STATUSES)[number];

export const STATUS_LABELS: Record<Status, string> = {
  saved: "Saved",
  referral_asked: "Referral asked",
  applied: "Applied",
  interview: "Interview",
  offer: "Offer",
  rejected: "Rejected",
};

export interface Application {
  id: number;
  company: string;
  title: string;
  url: string;
  source: string | null;
  externalId: string | null;
  status: Status;
  referralContact: string | null;
  notes: string | null;
  appliedAt: string | null;
  createdAt: string;
  updatedAt: string;
  resume: { id: number; name: string } | null; // the resume used for this application
}

// Resume library
export interface ResumeSummary {
  id: number;
  name: string;            // the role it's for, e.g. "Full-stack"
  filename: string | null;
  characters: number;
  isActive: boolean;       // jobs are scored against the active one
  forJob: string | null;   // the job a tailored version was made for
  updatedAt: string;
}

export interface Resume extends ResumeSummary {
  content: string;
}

// One collected job and how far it got (GET /api/jobs).
export type Stage = "blocked" | "filtered" | "shortlisted";
export interface JobRow {
  id: string;
  company: string;
  title: string;
  location: string;
  url: string;
  stage: Stage;
  reasons: string[];
}
export interface JobsPage {
  total: number;
  page: number;
  pageSize: number;
  counts: Record<Stage, number>;
  jobs: JobRow[];
}
export type FunnelView = "all" | "passed" | "shortlist";

// Filter pills (same names as server/src/filters.ts)
export type Rule = "level" | "location" | "worktype" | "posted" | "clearance" | "role" | "sponsorship";
export const LEVELS = ["internship", "entry", "mid", "experienced"] as const;
export type Level = (typeof LEVELS)[number];
export const WORK_TYPES = ["remote", "hybrid", "onsite"] as const;
export type WorkType = (typeof WORK_TYPES)[number];
export interface FilterOptions {
  levels: Level[];                  // which experience levels you want
  countries: string[];              // e.g. ["United States", "Not listed"]
  workTypes: WorkType[];
  postedWithinHours: number | null; // null = all time
  roles: string[];                  // role categories, e.g. "Software Engineering"
  roleMode: "show" | "hide";        // show only these roles, or hide them
  off: Rule[];                      // rules switched off (clearance + sponsorship = "No sponsorship needed")
}
// Filters a dropdown can set to "Any" (the rule is switched off).
export const ANY_RULES: Rule[] = ["level", "location", "worktype", "role", "clearance", "sponsorship"];

// The list opens with every job: all filters on "Any". The values underneath are what a filter
// starts from when you switch it back on.
export const DEFAULT_FILTERS: FilterOptions = {
  levels: ["entry"],
  countries: ["United States", "Not listed"],
  workTypes: ["remote", "hybrid", "onsite"],
  postedWithinHours: null,
  roles: ["Software Engineering", "Data Engineering & Analytics", "Data Science & ML"],
  roleMode: "show",
  off: [...ANY_RULES],
};

// Resume match + tailoring
export interface KeywordReport {
  matched: string[];
  missing: string[];
  coverage: number; // 0..1
  jobTitle?: string;
  minYears?: number | null; // years the posting asks for
}
export interface ConfirmedSkill {
  skill: string;
  note?: string;
}
export interface TailorResult {
  text: string;
  flags: string[];
  report: KeywordReport;
  reportAfter: KeywordReport;
}

// LinkedIn connections
export interface Connection {
  firstName: string;
  lastName: string;
  url: string | null;
  email: string | null;
  company: string;
  position: string;
  connectedOn: string | null;
}

// One job with its full description (GET /api/jobs/:id)
export interface JobFull {
  id: string;
  company: string;
  title: string;
  location: string;
  url: string;
  description: string;
  postedAt: string | null;
}

// Autofill profile (read by the Chrome extension)
export type Profile = Partial<Record<
  | "firstName" | "lastName" | "email" | "phone" | "city"
  | "linkedin" | "github" | "portfolio"
  | "school" | "degree" | "major" | "gradDate"
  | "currentCompany" | "currentTitle"
  | "authorizedToWork" | "needsSponsorship" | "howHeard"
  | "yearsExperience" | "veteranStatus" | "disabilityStatus",
  string
>> & { workHistory?: WorkEntry[] };

// One job in your work history (newest first), for "Employment" sections on applications.
export interface WorkEntry {
  title: string;
  company: string;
  location?: string;
  start: string; // "2024-01"
  end: string;   // "" when current
  current: boolean;
}

// Inbox (GET /api/inbox)
export const EMAIL_CATEGORIES = ["interview", "recruiter", "assessment", "offer", "rejection", "reminder", "applied", "verification", "job_alert", "other"] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number];
export const EMAIL_CATEGORY_LABELS: Record<EmailCategory, string> = {
  interview: "Interview", recruiter: "Recruiter", assessment: "Assessment", offer: "Offer", rejection: "Rejection",
  reminder: "Reminder", applied: "Applied", verification: "Verification", job_alert: "Job alerts", other: "Other",
};

export interface InboxEmail {
  id: number;
  gmailId: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: string;
  category: EmailCategory;
  sortedBy: "rule" | "ai" | "none";
  application: { id: number; company: string; title: string; status: Status } | null;
  statusChange: { from: Status; to: Status } | null;
  isRead: boolean;
}

export interface InboxResponse {
  googleReady: boolean;
  connected: boolean;
  email: string | null;
  lastSyncAt: string | null;
  emails: InboxEmail[];
}

export interface SyncResult {
  added: number;
  moved: { company: string; title: string; from: Status; to: Status }[];
  sortedByAI: number;
  hidden: number;
}

// Interview prep (made from the job description and your resume; quotes are checked against the resume)
export interface Prep {
  role: string;
  requirements: { skill: string; evidence: string | null; strength: "strong" | "some" | "gap" }[];
  technical: { question: string; tip: string }[];
  behavioral: { question: string; story: string | null }[];
  review: { topic: string; why: string }[];
  ask: string[];
  hadDescription: boolean;
  createdAt: string;
}

// Interview practice
export interface PracticeQuestion { question: string; type: "technical" | "behavioral"; skill: string | null; difficulty: "easy" | "medium" | "hard" }
export interface PracticeContext { title: string; company: string | null; description: string | null; skills: string[] }
export interface AnswerFeedback { score: number; verdict: string; strengths: string[]; improve: string[]; betterAnswer: string; followUp: string | null }

// ATS check (POST /api/ats)
export interface AtsCheck { id: string; label: string; status: "pass" | "warn" | "fail"; detail: string }
export interface AtsReport { score: number; checks: AtsCheck[]; matched: string[]; missing: string[] }

// Stronger bullets (POST /api/bullets): "improved" may have **bold** around numbers already in the bullet.
export interface BulletSuggestion { original: string; improved: string; why: string }
