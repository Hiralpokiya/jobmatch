// Builds the data for the public demo (web/src/demo/demo-data.json) from your last collection.
// Run: npm run demo:snapshot
//
// Privacy: the demo uses a FICTIONAL resume and fictional contacts. Nothing from your own
// resume, profile, applications or LinkedIn connections is included. Job postings are public.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { loadCollected } from "./jobCache.js";
import { buildMatches, DEFAULT_OPTIONS, type FilterOptions } from "./matches.js";
import { rankMatches } from "./rank.js";
import { extractSkills, keywordReport, SKILLS } from "./keywords.js";
import { minYearsRequired } from "./filters.js";

export const DEMO_RESUME = `ALEX RIVERA
Software Engineer
San Diego, CA | alex.rivera@example.com | github.com/example
SUMMARY
Software engineer with 1+ year of experience building web applications and REST APIs with React, TypeScript, Node.js and PostgreSQL.
TECHNICAL SKILLS
Languages: JavaScript, TypeScript, Python, SQL, HTML, CSS
Frontend: React, Next.js, Tailwind CSS
Backend: Node.js, Express.js, REST APIs, JWT
Data: PostgreSQL, MongoDB, Redis
Tools: Docker, Git, GitHub Actions (CI/CD), AWS, Agile (Scrum)
EXPERIENCE
Example Labs Jun 2025 – Present
Software Engineer
• Build full-stack features in React and Node.js for an internal analytics dashboard.
• Write unit tests with Jest and review pull requests before release.
Sample Startup Jan 2024 – May 2025
Software Engineering Intern
• Built REST APIs in Express.js backed by PostgreSQL.
• Automated a weekly report with Python and SQL.
PROJECTS
JobMatch Demo – React, TypeScript, Node.js
• A job search dashboard with filters, match labels and an applications tracker.
EDUCATION
State University May 2025
B.S. Computer Science
Relevant coursework: Data Structures, Algorithms, Databases, Software Engineering`;

const MAX_JOBS = 120;
// Wider than the app's defaults, so visitors see the filters change the list (the demo starts on Entry level).
const SNAPSHOT_OPTIONS: FilterOptions = {
  ...DEFAULT_OPTIONS,
  levels: ["internship", "entry", "mid"],
  roles: [...DEFAULT_OPTIONS.roles, "Design (UX/UI)", "Product Management"],
};
const PER_COMPANY = 4;
const DESC_CHARS = 2500; // a preview of each posting; the demo links to the original

const flat = (s: string) => s.replace(/\s+/g, " ").trim();

async function main() {
  const collected = await loadCollected(Number.MAX_SAFE_INTEGER);
  if (!collected) throw new Error("No saved collection. Start the server and click Run collector first.");

  const built = buildMatches(collected.jobs, collected.companies, [], SNAPSHOT_OPTIONS);
  const texts = new Map(collected.jobs.map((j) => [`${j.source}:${j.externalId}`, `${j.title}\n${j.description}`]));
  // No OpenAI in the demo: every job gets the same text similarity, so labels come from skills coverage.
  const ranked = await rankMatches(built.matches, texts, DEMO_RESUME, async (t) => t.map(() => [1, 0]));

  // Fresh postings first, at most PER_COMPANY per company, up to MAX_JOBS.
  const perCompany = new Map<string, number>();
  const picked = ranked
    .filter((m) => m.postedAt)
    .sort((a, b) => (b.postedAt! > a.postedAt! ? 1 : -1))
    .filter((m) => {
      const n = perCompany.get(m.company) ?? 0;
      if (n >= PER_COMPANY) return false;
      perCompany.set(m.company, n + 1);
      return true;
    })
    .slice(0, MAX_JOBS);
  // re-rank the picked set so labels are relative to the demo list
  const demoMatches = await rankMatches(picked, texts, DEMO_RESUME, async (t) => t.map(() => [1, 0]));

  const byId = new Map(collected.jobs.map((j) => [`${j.source}:${j.externalId}`, j]));
  const details: Record<string, unknown> = {};
  for (const m of demoMatches) {
    const job = byId.get(m.id)!;
    const description = job.description.length > DESC_CHARS ? `${job.description.slice(0, DESC_CHARS).trim()}…\n\n(Preview. Open the original posting for the full description.)` : job.description;
    details[m.id] = {
      job: { id: m.id, company: job.company, title: job.title, location: job.location, url: job.url, postedAt: job.postedAt?.toISOString() ?? null, description },
      keywords: { ...keywordReport(DEMO_RESUME, `${job.title}\n${job.description}`), jobTitle: job.title, minYears: minYearsRequired(job.description) },
      jobSkills: extractSkills(`${job.title}\n${job.description}`), // so the browser can rescore against an uploaded resume
    };
  }

  // A sample of the whole funnel for the "Jobs collected" view (titles only, no descriptions).
  const sampleRows = (built.allJobs ?? [])
    .filter((_, i) => i % Math.max(1, Math.floor((built.allJobs?.length ?? 1) / 300)) === 0)
    .slice(0, 300)
    .map((r) => ({ ...r, title: flat(r.title) }));

  const data = {
    generatedAt: new Date().toISOString(),
    resume: DEMO_RESUME,
    matches: { ...built, filters: { ...DEFAULT_OPTIONS, off: [] }, matches: demoMatches, allJobs: undefined, scored: true, errors: [], updatedAt: new Date(collected.at).toISOString(), searches: collected.searches },
    allJobs: sampleRows,
    allCounts: {
      blocked: built.allJobs?.filter((r) => r.stage === "blocked").length ?? 0,
      filtered: built.allJobs?.filter((r) => r.stage === "filtered").length ?? 0,
      shortlisted: built.allJobs?.filter((r) => r.stage === "shortlisted").length ?? 0,
    },
    details,
    // The skill patterns themselves, so the demo can find skills in a resume a visitor uploads.
    skillPatterns: SKILLS.map(([name, re]) => [name, re.source, re.flags]),
  };
  const out = new URL("../../web/src/demo/demo-data.json", import.meta.url);
  await mkdir(new URL("./", out), { recursive: true });
  await writeFile(out, JSON.stringify(data));
  const kb = Math.round(JSON.stringify(data).length / 1024);
  console.log(`Demo data: ${demoMatches.length} jobs from ${perCompany.size} companies, ${sampleRows.length} funnel rows, ${kb} KB -> web/src/demo/demo-data.json`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
