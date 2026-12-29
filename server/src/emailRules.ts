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

// Proof an email is about a job search: job words in the text, or sent by a hiring system / job board.
// Used so a dentist "reminder" or a bank "verify your email" never lands in the Inbox.
const JOB_WORDS = /\b(job|jobs|application|applied|applying|candidate|candidacy|position|role|interview|recruit\w*|hiring|career|careers|resume|talent|opportunit\w*|requisition)\b/i;
const JOB_SENDERS = /@([\w-]+\.)*(greenhouse\.io|greenhouse-mail\.io|lever\.co|hire\.lever\.co|ashbyhq\.com|myworkday\.com|myworkdayjobs\.com|workday\.com|smartrecruiters\.com|workablemail\.com|workable\.com|icims\.com|jobvite\.com|bamboohr\.com|taleo\.net|successfactors\.com|linkedin\.com|indeed\.com|indeedemail\.com|glassdoor\.com|ziprecruiter\.com|wellfound\.com|dice\.com|hackerrank\.com|codesignal\.com|codility\.com|hirevue\.com)$/i;

export function looksJobRelated(e: EmailHead): boolean {
  return JOB_SENDERS.test(e.fromEmail) || JOB_WORDS.test(`${e.subject}\n${e.snippet}`) || JOB_WORDS.test(e.fromName);
}

// The ways companies say no. Also checked in the full text of "thank you for applying" emails (bodyCategory).
const REJECTION_PHRASES = [
  "unfortunately", "regret to inform", "not (be )?moving forward", "not to (move|go) forward", "will not be (moving|proceeding|advancing)",
  "decided (to|not to) (move|go|proceed) (forward )?with (other|another)", "(decided to )?(pursue|proceed|move forward) with (other|another) (candidate|applicant)s?",
  "not selected", "were not selected", "no longer (being )?considered", "(position|role|job) has been filled", "filled the (position|role)",
  "pursue other candidates", "other candidates whose", "another (candidate|applicant)( whose)?", "(more|most) closely (fit|match|align)",
  "not (a|the right) (fit|match) (for|at) this time", "unable to offer you", "won't be (moving|proceeding)",
];
const REJECTION = new RegExp(`\\b(${REJECTION_PHRASES.join("|")})\\b`, "i");
// For a whole email, only phrases that clearly mean "no" (confirmations can say "Unfortunately, due to
// the volume of applications we can't reply to everyone").
const REJECTION_IN_BODY = new RegExp(`\\b(${REJECTION_PHRASES.filter((p) => p !== "unfortunately").join("|")})\\b`, "i");

// Checked in this order; the first rule that matches wins. Rejections come before "applied"
// because "Thank you for applying ... unfortunately" is a rejection.
// Rules marked "needs proof" only count when the email also looks job-related (see above).
const NEEDS_PROOF = new Set<Category>(["verification", "reminder", "job_alert", "recruiter", "interview", "assessment", "rejection"]);
const RULES: [Category, RegExp][] = [
  ["verification", /\b(verify (your )?(email|account)|verification code|confirm your (email|account)|one[- ]time (code|passcode)|security code|activate your account)\b/i],
  ["rejection", REJECTION],
  ["offer", /\b(offer letter|pleased to (extend|offer)|extend (you )?an offer|job offer|offer of employment)\b/i],
  ["assessment", /\b(assessment|coding (challenge|test|exercise)|online assessment|hackerrank|codesignal|codility|take[- ]home|technical (test|challenge))\b/i],
  ["interview", /\b(interview|phone screen|schedule (a|your) (call|time|chat)|availability for a (call|chat)|meet with (the|our) team|next steps? in (the|our) (process|hiring))\b/i],
  ["reminder", /\b(continue (to|your) apply\w*|complete your application|finish (your application|applying)|application (is )?incomplete|reminder|don't forget)\b/i],
  ["applied", /\b(thank(s| you) for (applying|your application|your interest)|application (has been )?(received|submitted)|we('ve| have) received your application|application confirmation|successfully applied)\b/i],
  ["job_alert", /\b(job alerts?|jobs? (you|for you)|new jobs|recommended jobs|jobs matching|similar jobs|is hiring|apply now)\b/i],
  ["recruiter", /\b(recruiter|talent (acquisition|partner)|your background|your profile|came across your|opportunity at|open to (new )?opportunities|reaching out)\b/i],
];

// The category, or null when no rule is sure (those can go to AI).
export function classifyByRules(e: EmailHead): Category | null {
  const text = `${e.subject}\n${e.snippet}`;
  const jobRelated = looksJobRelated(e);
  for (const [category, re] of RULES) {
    if (re.test(text) && (jobRelated || !NEEDS_PROOF.has(category))) return category;
  }
  // Job-alert senders send many emails with varied subjects.
  if (/(jobalerts|jobs-noreply|alerts?@|jobs@(linkedin|indeed)|@(indeed|glassdoor|ziprecruiter)\.)/i.test(e.fromEmail)) return "job_alert";
  return null;
}

// Reading the whole email (only for "applied" ones, see inbox.ts): only a clear rejection or offer
// changes the category. Interview words are not trusted here: a confirmation often says
// "if you're selected for an interview, we'll contact you".
const OFFER = /\b(offer letter|pleased to (extend|offer)|extend (you )?an offer|offer of employment)\b/i;
export function bodyCategory(text: string): Category | null {
  const t = text.slice(0, 6000);
  if (OFFER.test(t)) return "offer";
  if (REJECTION_IN_BODY.test(t)) return "rejection";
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
