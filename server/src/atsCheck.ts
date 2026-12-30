// ATS check: what applicant tracking systems (and recruiters skimming them) look for, as a checklist.
// Pure checks on the resume text, plus a "parse check": the resume is turned into the PDF JobMatch
// attaches, then read back with a PDF text extractor (as an ATS would) to confirm nothing is lost.
import { extractText, getDocumentProxy } from "unpdf";
import { resumeBlocks } from "./resumeBlocks.js";
import { resumePdf } from "./pdf.js";

export type CheckStatus = "pass" | "warn" | "fail";
export interface AtsCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}
export interface AtsReport {
  score: number; // 0-100
  checks: AtsCheck[];
}
export interface KeywordInput {
  matched: string[];
  missing: string[];
}

const plain = (s: string) => s.replace(/\*\*/g, "");
const list = (items: string[], max = 6) => items.slice(0, max).join(", ") + (items.length > max ? ` and ${items.length - max} more` : "");

// Words that describe the posting, not the role: "Senior", "Hybrid", "(Remote)", "II"...
const TITLE_NOISE = /\b(senior|sr|junior|jr|lead|principal|staff|entry[- ]level|new grad(uate)?|associate|intern(ship)?|i{1,3}|iv|remote|hybrid|on-?site|contract|full[- ]time|part[- ]time|\d{4})\b/gi;
export function coreTitle(title: string): string {
  return title
    .split(/\s[-–|:]\s|\(|,/)[0]
    .replace(TITLE_NOISE, " ")
    .replace(/[^a-zA-Z+#/ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STANDARD_HEADINGS = /^(summary|professional summary|profile|objective|(work |professional |relevant )?experience|employment( history)?|work history|education|(technical )?skills|skills( &| and) tools|core competencies|projects|(academic |personal |technical )?projects|certifications?|licenses( (&|and) certifications)?|awards|honors|publications|leadership|volunteer( experience)?|activities|research( experience)?|languages|interests|achievements|coursework|relevant coursework)$/i;
const WEAK_OPENER = /^(responsible for|worked on|helped|assisted|participated in|involved in|duties included|tasked with|handled|was part of)\b/i;

export function atsChecks(text: string, job: { title: string }, keywords: KeywordInput): AtsCheck[] {
  const t = plain(text);
  const lines = t.split("\n").map((l) => l.trim()).filter(Boolean);
  const blocks = resumeBlocks(t);
  const headings = blocks.filter((b) => b.kind === "heading").map((b) => (b as { text: string }).text);
  const bullets = blocks.flatMap((b) => (b.kind === "bullets" ? b.items : []));
  const checks: AtsCheck[] = [];

  // 1. Keywords from the job
  const total = keywords.matched.length + keywords.missing.length;
  const coverage = total ? keywords.matched.length / total : 1;
  checks.push({
    id: "keywords",
    label: "Job keywords",
    status: coverage >= 0.7 ? "pass" : coverage >= 0.5 ? "warn" : "fail",
    detail: total
      ? `Has ${keywords.matched.length} of the job's ${total} keywords (${Math.round(coverage * 100)}%).${keywords.missing.length ? ` Missing: ${list(keywords.missing)}. Add only the ones you've really used.` : ""}`
      : "The job doesn't name specific skills.",
  });

  // 2. The job title, word for word (many ATS searches start with it)
  const core = coreTitle(job.title);
  const hasTitle = core.length > 2 && t.toLowerCase().includes(core.toLowerCase());
  checks.push({
    id: "title",
    label: "Job title on your resume",
    status: !core || hasTitle ? "pass" : "warn",
    detail: !core ? "No clear job title to look for." : hasTitle ? `"${core}" appears on your resume.` : `"${core}" doesn't appear. If it fits your experience, use it in your summary (e.g. "${core} with …").`,
  });

  // 3. Contact details near the top
  const top = lines.slice(0, 6).join(" ");
  const missingContact = [
    !/[\w.+-]+@[\w-]+\.[\w.]+/.test(top) && "email",
    !/\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(top) && "phone",
    !/linkedin\.com\/in\//i.test(top) && "LinkedIn",
  ].filter(Boolean) as string[];
  checks.push({
    id: "contact",
    label: "Contact details",
    status: !missingContact.length ? "pass" : missingContact.some((m) => m !== "LinkedIn") ? "fail" : "warn",
    detail: !missingContact.length ? "Email, phone and LinkedIn are at the top." : `Add your ${list(missingContact)} to the lines under your name.`,
  });

  // 4. Section headings an ATS recognizes
  const has = (re: RegExp) => headings.some((h) => re.test(h));
  const missingSections = [
    !has(/experience|employment|work history/i) && "EXPERIENCE",
    !has(/education/i) && "EDUCATION",
    !has(/skills|competencies/i) && "SKILLS",
  ].filter(Boolean) as string[];
  const odd = headings.filter((h) => !STANDARD_HEADINGS.test(h.trim()));
  checks.push({
    id: "headings",
    label: "Standard section headings",
    status: missingSections.length ? "fail" : odd.length ? "warn" : "pass",
    detail: missingSections.length
      ? `No ${list(missingSections)} section found. Use plain headings in capitals, on their own line.`
      : odd.length
        ? `Unusual heading${odd.length > 1 ? "s" : ""}: ${list(odd.map((h) => `"${h}"`))}. ATS look for standard names like EXPERIENCE, PROJECTS, SKILLS.`
        : `Found ${headings.length} standard sections.`,
  });

  // 5. Dates: present on every role, in one format
  const entries = blocks.filter((b) => b.kind === "entry").map((b) => (b as { right: string }).right);
  const formats = new Set(entries.map((d) => (/[a-z]{3}/i.test(d) ? "Mon YYYY" : /\d{1,2}\/\d{4}/.test(d) ? "MM/YYYY" : "YYYY")));
  checks.push({
    id: "dates",
    label: "Dates",
    status: !entries.length ? "warn" : formats.size > 1 ? "warn" : "pass",
    detail: !entries.length
      ? "No dated roles found. Put dates at the end of each job's line, like \"Oct 2024 – Present\"."
      : formats.size > 1
        ? `Mixed date formats (${[...formats].join(", ")}). Pick one, e.g. "Oct 2024 – Present".`
        : `${entries.length} dated entries, all as ${[...formats][0]}.`,
  });

  // 6. Bullets that show results (numbers)
  const withNumbers = bullets.filter((b) => /\d/.test(b)).length;
  const share = bullets.length ? withNumbers / bullets.length : 0;
  checks.push({
    id: "metrics",
    label: "Bullets with numbers",
    status: !bullets.length ? "fail" : share >= 0.4 ? "pass" : share >= 0.2 ? "warn" : "fail",
    detail: !bullets.length
      ? "No bullet points found. Start each achievement with \"• \"."
      : `${withNumbers} of ${bullets.length} bullets have a number (${Math.round(share * 100)}%). Aim for 40%+: users, %, time saved, data size, team size. Only real numbers.`,
  });

  // 7. Weak openers
  const weak = bullets.filter((b) => WEAK_OPENER.test(b));
  checks.push({
    id: "verbs",
    label: "Strong action verbs",
    status: weak.length === 0 ? "pass" : weak.length <= 2 ? "warn" : "fail",
    detail: weak.length
      ? `${weak.length} bullet${weak.length > 1 ? "s start" : " starts"} weakly, e.g. "${weak[0].slice(0, 60)}${weak[0].length > 60 ? "…" : ""}". Start with what you did: Built, Designed, Reduced, Led…`
      : "Bullets start with action verbs.",
  });

  // 8. Length
  const words = t.split(/\s+/).filter(Boolean).length;
  checks.push({
    id: "length",
    label: "Length",
    status: words < 250 ? "warn" : words > 850 ? "warn" : "pass",
    detail: words < 250 ? `${words} words: thin. Add more detail to your roles and projects.` : words > 850 ? `${words} words: likely over one page. Cut the least relevant bullets.` : `${words} words, about one page.`,
  });

  return checks;
}

// Renders the PDF JobMatch would attach and reads it back like an ATS: pages, and whether the
// name, email and every section heading come out as text, in order.
export async function parseCheck(text: string): Promise<AtsCheck> {
  try {
    const t = plain(text);
    const pdf = await resumePdf(text, "Resume");
    const doc = await getDocumentProxy(new Uint8Array(pdf));
    const { text: extracted } = await extractText(doc, { mergePages: true });
    const out = (Array.isArray(extracted) ? extracted.join("\n") : extracted).replace(/\s+/g, " ").toLowerCase();
    const blocks = resumeBlocks(t);
    const expected = [
      ...blocks.filter((b) => b.kind === "name").map((b) => (b as { text: string }).text),
      ...(t.match(/[\w.+-]+@[\w-]+\.[\w.]+/) ?? []),
      ...blocks.filter((b) => b.kind === "heading").map((b) => (b as { text: string }).text),
    ].map((s) => s.replace(/\s+/g, " ").toLowerCase());
    const lost = expected.filter((s) => !out.includes(s));
    let pos = 0;
    let inOrder = true;
    for (const s of expected) {
      const i = out.indexOf(s, pos);
      if (i === -1) continue;
      if (i < pos) inOrder = false;
      pos = i;
    }
    const pages = doc.numPages;
    const status: CheckStatus = lost.length ? "fail" : pages > 1 || !inOrder ? "warn" : "pass";
    const detail = lost.length
      ? `An ATS couldn't read: ${list(lost.map((s) => `"${s}"`))}. Check for unusual characters.`
      : `Reads back cleanly as text${inOrder ? ", in order" : " (but out of order)"}. ${pages} page${pages > 1 ? "s" : ""}${pages > 1 ? ": for entry-level roles, one page is safer." : "."}`;
    return { id: "parse", label: "ATS can read the PDF", status, detail };
  } catch (err) {
    return { id: "parse", label: "ATS can read the PDF", status: "warn", detail: `Couldn't test the PDF: ${(err as Error).message}` };
  }
}

// Keywords count for 40 points; each other check shares the remaining 60 (pass = full, warn = half).
export function atsScore(checks: AtsCheck[], keywords: KeywordInput): number {
  const total = keywords.matched.length + keywords.missing.length;
  const coverage = total ? keywords.matched.length / total : 1;
  const rest = checks.filter((c) => c.id !== "keywords");
  const per = rest.length ? 60 / rest.length : 0;
  const points = rest.reduce((sum, c) => sum + (c.status === "pass" ? per : c.status === "warn" ? per / 2 : 0), 0);
  return Math.round(coverage * 40 + points);
}

export async function atsReport(text: string, job: { title: string }, keywords: KeywordInput): Promise<AtsReport> {
  const checks = [...atsChecks(text, job, keywords), await parseCheck(text)];
  return { score: atsScore(checks, keywords), checks };
}
