// Sorting job emails without AI: which kind of email is it, which company is it from,
// and what should happen to the matching application?
import { companyKey, sameCompany } from "./connections.js";
import type { Application, Status } from "./applications.js";

export const CATEGORIES = ["interview", "recruiter", "assessment", "offer", "rejection", "reminder", "applied", "verification", "job_alert", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface EmailHead {
  fromName: string;   // "Robinhood Recruiting"
  fromEmail: string;  // "no-reply@greenhouse.io"
  subject: string;
  snippet: string;    // Gmail's short preview of the body
}

// Checked in this order; the first rule that matches wins. Rejections come before "applied"
// because "Thank you for applying ... unfortunately" is a rejection.
const RULES: [Category, RegExp][] = [
  ["verification", /\b(verify (your )?(email|account)|verification code|confirm your (email|account)|one[- ]time (code|passcode)|security code|activate your account)\b/i],
  ["rejection", /\b(unfortunately|not (be )?moving forward|decided to (move|go) forward with other|not selected|no longer (being )?considered|position has been filled|will not be proceeding|pursue other candidates|regret to inform|other candidates whose)\b/i],
  ["offer", /\b(offer letter|pleased to (extend|offer)|extend (you )?an offer|job offer|offer of employment)\b/i],
  ["assessment", /\b(assessment|coding (challenge|test|exercise)|online assessment|hackerrank|codesignal|codility|take[- ]home|technical (test|challenge))\b/i],
  ["interview", /\b(interview|phone screen|schedule (a|your) (call|time|chat)|availability for a (call|chat)|meet with (the|our) team|next steps? in (the|our) (process|hiring))\b/i],
  ["reminder", /\b(continue (to|your) apply|complete your application|finish (your|applying)|application (is )?incomplete|reminder|don't forget)\b/i],
  ["applied", /\b(thank(s| you) for (applying|your application|your interest)|application (has been )?(received|submitted)|we('ve| have) received your application|application confirmation|successfully applied)\b/i],
  ["job_alert", /\b(job alert|jobs? (you|for you)|new jobs|recommended jobs|jobs matching|similar jobs|is hiring|apply now)\b/i],
  ["recruiter", /\b(recruiter|talent (acquisition|partner)|your background|your profile|came across your|opportunity at|open to (new )?opportunities|reaching out)\b/i],
];

// The category, or null when no rule is sure (those can go to AI).
export function classifyByRules(e: EmailHead): Category | null {
  const text = `${e.subject}\n${e.snippet}`;
  for (const [category, re] of RULES) if (re.test(text)) return category;
  // Job-alert senders send many emails with varied subjects.
  if (/(jobalerts|jobs-noreply|alerts?@|jobs@(linkedin|indeed)|@(indeed|glassdoor|ziprecruiter)\.)/i.test(e.fromEmail)) return "job_alert";
  return null;
}

// Hiring systems that send email on behalf of companies: their domain says nothing about the company.
const ATS_DOMAINS = /(greenhouse|lever|ashbyhq|workday|myworkday|smartrecruiters|workable|icims|jobvite|bamboohr|taleo|successfactors|gmail|outlook|yahoo|hotmail|linkedin|indeed|glassdoor|ziprecruiter|hire|recruitee|breezy|jazzhr|rippling|dover)/i;
const GENERIC_NAME = /\b(recruiting|recruitment|careers?|talent( acquisition)?|hiring( team)?|jobs?|team|hr|people|notifications?|no[- ]?reply|do not reply)\b/gi;

// Best guesses for the company an email is from, most reliable first.
export function companyCandidates(e: EmailHead): string[] {
  const out: string[] = [];
  // "Robinhood Recruiting" -> "Robinhood"
  const name = e.fromName.replace(GENERIC_NAME, " ").replace(/[|·,@-]+/g, " ").replace(/\s+/g, " ").trim();
  if (name && !/^(the)$/i.test(name)) out.push(name);
  // "Thank you for applying to Stripe" / "Your application at Figma" / "Interview with Ramp"
  const m = e.subject.match(/\b(?:to|at|with|from)\s+([A-Z][\w&.'-]*(?:\s+[A-Z][\w&.'-]*){0,3})/);
  if (m) out.push(m[1]);
  // careers@robinhood.com -> "robinhood"
  const domain = e.fromEmail.split("@")[1]?.toLowerCase() ?? "";
  const root = domain.split(".").slice(-2, -1)[0];
  if (root && !ATS_DOMAINS.test(domain)) out.push(root);
  return [...new Set(out.filter((c) => companyKey(c).length >= 2))];
}

// The tracked application an email is about: same company, and the email came after you saved/applied.
export function matchApplication(e: EmailHead, receivedAt: Date, apps: Application[]): Application | null {
  const candidates = companyCandidates(e);
  const DAY = 86_400_000;
  const matching = apps
    .filter((a) => candidates.some((c) => sameCompany(a.company, c)))
    .filter((a) => receivedAt.getTime() >= new Date(a.createdAt).getTime() - DAY)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  if (!matching.length) return null;
  // Several jobs at that company: prefer the longest title that appears in the email
  // ("Software Engineer, Developer Infrastructure" beats "Software Engineer").
  const text = `${e.subject} ${e.snippet}`.toLowerCase();
  const byTitle = matching.filter((a) => text.includes(a.title.toLowerCase())).sort((a, b) => b.title.length - a.title.length);
  return byTitle[0] ?? matching[0];
}

const RANK: Record<Status, number> = { saved: 0, referral_asked: 1, applied: 2, interview: 3, offer: 4, rejected: 5 };

// What an email means for an application's status, or null to leave it alone.
// Never moves backwards, and never reopens a rejected application or touches an offer.
export function statusAfterEmail(category: Category, current: Status): Status | null {
  if (current === "offer") return null;
  if (current === "rejected") return category === "offer" ? "offer" : null;
  switch (category) {
    case "rejection": return "rejected";
    case "offer": return "offer";
    case "interview":
    case "assessment": return RANK[current] < RANK.interview ? "interview" : null;
    case "applied": return RANK[current] < RANK.applied ? "applied" : null;
    default: return null;
  }
}
