// Public demo mode (VITE_DEMO=true): answers every /api/... request inside the browser
// from a snapshot of real public job postings and a fictional resume. No server, no database,
// no OpenAI. Anything a visitor changes lives in memory and resets on refresh.
import snapshot from "./demo-data.json";
import type { Application, FilterOptions, InboxEmail, JobRow, Match, Status } from "../types";
import { resumeFileToText } from "./readResume";

type Json = object; // any JSON-able value
const ok = (body: Json, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (status: number, error: string) => ok({ error }, status);

// The demo starts with the snapshot built into the site, then swaps in live jobs from /api/demo-live.
type DemoData = typeof snapshot;
let data: DemoData = snapshot;
let matches = data.matches.matches as unknown as Match[];
type Report = { matched: string[]; missing: string[]; coverage: number; jobTitle?: string; minYears?: number | null };
type Details = Record<string, { job: Record<string, unknown>; keywords: Report; jobSkills: string[] }>;
let details = data.details as unknown as Details;

// ---- rescoring against whichever resume is active (an uploaded one included) ----
const PATTERNS = (data.skillPatterns as [string, string, string][]).map(([name, src, flags]) => [name, new RegExp(src, flags)] as const);
const skillsIn = (text: string) => PATTERNS.filter(([, re]) => re.test(text)).map(([name]) => name);

// Same idea as the server: share of the job's skills on the resume, labels by position in the list,
// and never "Strong" when the job names 4+ tools and fewer than half are on the resume.
const DEMO_KEYWORDS = ["React", "TypeScript", "JavaScript", "Node.js", "Python", "Java", "Go", "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "AWS", "GCP", "Azure", "Docker", "Kubernetes", "Terraform", "GraphQL", "REST", "Kafka", "Spark", "Airflow", "dbt", "Snowflake", "CI/CD", "Microservices", "Git", "Agile", "Tableau", "Machine Learning", "Data Modeling", "ETL", "Unit Testing"];
const demoPreps = new Set<number>(); // demo: preps "made" in this visit

function rescore(resumeText: string) {
  const have = new Set(skillsIn(resumeText));
  const scored = matches.map((m) => {
    const d = details[m.id];
    const jobSkills = d?.jobSkills ?? [];
    const matched = jobSkills.filter((s) => have.has(s));
    const missing = jobSkills.filter((s) => !have.has(s));
    // A posting that names no skills we recognise can't show it fits you, so it ranks below real matches.
    const coverage = jobSkills.length ? matched.length / jobSkills.length : 0.2;
    if (d) d.keywords = { ...d.keywords, matched, missing, coverage: Number(coverage.toFixed(2)) };
    return { ...m, score: Number(coverage.toFixed(3)), skills: { matched: matched.length, total: jobSkills.length, missing, found: matched } };
  });
  scored.sort((a, b) => b.score - a.score);
  const n = scored.length;
  const strong = Math.max(1, Math.ceil(n * 0.25));
  const possibleFrom = n - Math.floor(n * 0.25);
  matches = scored.map((m, i) => {
    let fit: Match["fit"] = i < strong ? "strong" : i >= possibleFrom ? "possible" : "good";
    // The demo has no AI similarity, so "Strong" also needs at least half of the job's skills.
    if (fit === "strong" && (m.skills.total === 0 || m.skills.matched / m.skills.total < 0.5)) fit = "good";
    const first = scored.findIndex((x) => x.score === m.score);
    return { ...m, fit, percentile: n > 1 ? Math.round((100 * (n - 1 - first)) / (n - 1)) : 100 };
  });
  const order = { strong: 0, good: 1, possible: 2 } as const;
  matches.sort((a, b) => order[a.fit ?? "possible"] - order[b.fit ?? "possible"] || (b.score ?? 0) - (a.score ?? 0));
}
const now = new Date().toISOString();

// ---- things a visitor can change (in memory) ----
let applications: Application[] = [
  sampleApp(1, matches[0], "referral_asked", "Jordan Lee (sample contact)"),
  sampleApp(2, matches[1], "applied"),
  sampleApp(3, matches[2], "saved"),
].filter(Boolean) as Application[];
let nextAppId = 10;

// Sample inbox (fictional emails about the sample jobs), so the demo shows what Gmail sorting looks like.
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
function sampleEmail(id: number, m: Match | undefined, category: InboxEmail["category"], fromName: string, subject: string, snippet: string, hours: number, isRead = false): InboxEmail | null {
  const company = m?.company ?? "Example Co";
  return {
    id, gmailId: `demo${id}`, threadId: `demo${id}`, fromName: fromName.replace("{c}", company), fromEmail: "no-reply@example.com",
    subject: subject.replace("{c}", company).replace("{t}", m?.title ?? "Software Engineer"), snippet: snippet.replace("{c}", company),
    receivedAt: hoursAgo(hours), category, sortedBy: "rule", application: null, statusChange: null, isRead,
  };
}
let inboxConnected = true;
let inbox: InboxEmail[] = [
  sampleEmail(1, matches[1], "interview", "{c} Recruiting", "Interview invitation: {t}", "Hi Alex, thanks for applying to {c}! We'd like to schedule a 30-minute phone screen…", 3),
  sampleEmail(2, matches[3], "assessment", "{c} Talent", "Your {c} coding assessment", "Please complete the online assessment within 7 days…", 20),
  sampleEmail(3, matches[4], "reminder", "{c} Careers", "Continue to apply for the job {t}", "You started an application but didn't finish it…", 30),
  sampleEmail(4, matches[5], "recruiter", "Sam Patel ({c})", "Quick chat about a role at {c}?", "I came across your profile and think you'd be a great fit…", 46),
  sampleEmail(5, matches[2], "applied", "{c} Recruiting", "Thank you for applying to {c}", "We've received your application and will review it soon.", 52, true),
  sampleEmail(6, matches[6], "rejection", "{c} Recruiting", "Update on your application", "Unfortunately, we've decided to move forward with other candidates…", 70, true),
  sampleEmail(7, undefined, "job_alert", "Job board alerts", "12 new jobs for Software Engineer", "Software Engineer at companies hiring near you…", 80, true),
  sampleEmail(8, undefined, "verification", "Example Careers", "Verify your email address", "Your verification code is 482913.", 96, true),
].filter((e): e is InboxEmail => e !== null);
// The interview email moved the sample application from Applied to Interview (shows the Undo link).
{
  const app = applications.find((a) => a.id === 2);
  if (app && inbox[0]) {
    app.status = "interview";
    inbox[0] = { ...inbox[0], application: { id: app.id, company: app.company, title: app.title, status: "interview" }, statusChange: { from: "applied", to: "interview" } };
  }
}

function sampleApp(id: number, m: Match | undefined, status: Status, referralContact: string | null = null): Application | null {
  if (!m) return null;
  return {
    id, company: m.company, title: m.title, url: m.url, source: null, externalId: null, status, referralContact,
    notes: null, appliedAt: status === "applied" ? now : null, createdAt: now, updatedAt: now, resume: null,
  };
}

let resumes = [
  { id: 1, name: "Full-stack (sample)", filename: "Alex_Rivera_Resume.pdf" as string | null, content: data.resume, isActive: true, forJob: null as string | null, updatedAt: now },
];
let nextResumeId = 2;
const activeText = () => resumes.find((r) => r.isActive)?.content ?? data.resume;
const summary = (r: (typeof resumes)[number]) => {
  const { content, ...rest } = r;
  return { ...rest, characters: content.length };
};

let profile: Record<string, string> = {
  firstName: "Alex", lastName: "Rivera", email: "alex.rivera@example.com", city: "San Diego, CA",
  github: "https://github.com/example", school: "State University", degree: "Bachelor of Science",
  major: "Computer Science", gradDate: "May 2025", currentCompany: "Example Labs", currentTitle: "Software Engineer",
  yearsExperience: "1", authorizedToWork: "Yes", needsSponsorship: "No", howHeard: "Company website",
};

// ---- the same filters the real server applies, on the snapshot ----
function parseFilters(q: URLSearchParams): FilterOptions {
  const list = (k: string) => (q.get(k) ?? "").split(",").filter(Boolean);
  const defaults = data.matches.filters as unknown as FilterOptions;
  return {
    levels: (list("levels").length ? list("levels") : defaults.levels) as FilterOptions["levels"],
    countries: list("countries").length ? list("countries") : defaults.countries,
    workTypes: (list("workTypes").length ? list("workTypes") : defaults.workTypes) as FilterOptions["workTypes"],
    postedWithinHours: q.get("posted") ? Number(q.get("posted")) : null,
    roles: list("roles").length ? list("roles") : defaults.roles,
    roleMode: q.get("roleMode") === "hide" ? "hide" : "show",
    off: list("off") as FilterOptions["off"],
  };
}

function filtered(f: FilterOptions): Match[] {
  const cutoff = f.postedWithinHours ? Date.now() - f.postedWithinHours * 3_600_000 : null;
  const any = (rule: FilterOptions["off"][number]) => f.off.includes(rule); // filter set to "Any"
  return matches.filter((m) =>
    (any("level") || f.levels.includes(m.level)) &&
    (any("worktype") || f.workTypes.includes(m.workType)) &&
    (any("role") || (f.roleMode === "show" ? f.roles.includes(m.role) : !f.roles.includes(m.role))) &&
    (!cutoff || (m.postedAt && new Date(m.postedAt).getTime() >= cutoff)),
  );
}

// ---- "tailoring" in the demo: put the job's skills first, add only what the visitor confirmed ----
function demoTailor(id: string, confirmed: { skill: string }[]) {
  const kw = details[id]?.keywords ?? { matched: [], missing: [], coverage: 0 };
  const extra = confirmed.map((c) => c.skill).filter((s) => kw.missing.includes(s));
  let text = activeText();
  // add confirmed skills to a skills line if the resume has one, otherwise as a new line
  if (extra.length && !/(Tools|Skills|Technologies)[^\n]*:/i.test(text)) text += `\nAdditional skills: ${extra.join(", ")}`;
  else if (extra.length) text = text.replace(/((?:Tools|Skills|Technologies)[^\n]*:[^\n]*)/i, `$1, ${extra.join(", ")}`);
  const job = details[id]?.job as { title?: string; company?: string } | undefined;
  text = text.replace(
    /SUMMARY\n[^\n]*/i,
    `SUMMARY\nSoftware engineer with 1+ year of experience building web applications with ${[...kw.matched, ...extra].slice(0, 4).join(", ") || "React, TypeScript and Node.js"}, looking to bring that experience to ${job?.company ?? "your team"}.`,
  );
  const total = kw.matched.length + kw.missing.length;
  const after = total ? Number(((kw.matched.length + extra.length) / total).toFixed(2)) : 0;
  return {
    text,
    flags: [],
    report: kw,
    reportAfter: { matched: [...kw.matched, ...extra], missing: kw.missing.filter((s) => !extra.includes(s)), coverage: after },
  };
}

async function handle(url: URL, method: string, body: unknown, headers: Headers): Promise<Response> {
  const p = url.pathname;
  const q = url.searchParams;

  // The demo has no accounts: everyone is the same sample visitor.
  if (p === "/api/auth/me") return ok({ user: { id: 0, email: "demo@example.com", name: "Demo visitor", hasPassword: false, hasGoogle: false }, google: false });
  if (p === "/api/auth/logout") return ok({ ok: true });

  // inbox (sample data, nothing is read from anyone's email)
  if (p === "/api/inbox" && method === "GET") return ok({ googleReady: true, connected: inboxConnected, email: inboxConnected ? "alex.rivera@example.com" : null, lastSyncAt: inboxConnected ? hoursAgo(0.05) : null, emails: inboxConnected ? inbox : [] });
  if (p === "/api/inbox/status") return ok({ unread: inboxConnected ? inbox.filter((e) => !e.isRead).length : 0, lastSyncAt: hoursAgo(0.05), latestId: inbox[0]?.id ?? null });
  if (p === "/api/inbox/sync") return ok({ added: 0, moved: [], sortedByAI: 0, hidden: 0 });
  if (p === "/api/inbox/read-all") { inbox = inbox.map((e) => ({ ...e, isRead: true })); return ok({ ok: true }); }
  if (/^\/api\/inbox\/\d+\/message$/.test(p)) {
    const e = inbox.find((x) => x.id === Number(p.split("/")[3]));
    if (!e) return fail(404, "Email not found.");
    inbox = inbox.map((x) => (x.id === e.id ? { ...x, isRead: true } : x));
    return ok({ from: e.fromName, to: "alex.rivera@example.com", date: e.receivedAt, subject: e.subject, text: null, attachments: [], gmailLink: "https://mail.google.com/",
      html: `<p>Hi Alex,</p><p>${e.snippet}</p><p>This is a sample email in the JobMatch demo. With Gmail connected, your real job emails open right here.</p><p>Best,<br>${e.fromName}</p>` });
  }
  if (/^\/api\/inbox\/\d+\/read$/.test(p)) { const id = Number(p.split("/")[3]); inbox = inbox.map((e) => (e.id === id ? { ...e, isRead: true } : e)); return ok({ ok: true }); }
  if (/^\/api\/inbox\/\d+\/undo$/.test(p)) {
    const id = Number(p.split("/")[3]);
    const e = inbox.find((x) => x.id === id);
    if (!e?.statusChange || !e.application) return fail(404, "Nothing to undo.");
    const app = applications.find((a) => a.id === e.application!.id);
    if (app) app.status = e.statusChange.from;
    inbox = inbox.map((x) => (x.id === id ? { ...x, statusChange: null } : x));
    return ok({ application: app });
  }
  if (p === "/api/gmail" && method === "DELETE") { inboxConnected = false; return ok({ ok: true }); }
  if (p === "/api/gmail/connect") return fail(400, "The demo can't connect a real Gmail. Run JobMatch locally to try it.");

  if (p === "/api/settings") return ok(method === "PUT" ? (body as object) : { filters: null, sort: null }); // demo: not kept

  if (p === "/api/matches") {
    if (q.get("refresh") === "1") await fetchLive(true);                   // Run collector: wait for live jobs
    else if (liveLoad) await Promise.race([liveLoad, wait(3500)]);      // first visit: live if it's quick, else snapshot
    const f = parseFilters(q);
    // Same as the real server: sort, then one page (?page=&pageSize=&sort=).
    const rank = { strong: 0, good: 1, possible: 2 } as const;
    const time = (m: Match) => (m.postedAt ? new Date(m.postedAt).getTime() : -Infinity);
    const sort = q.get("sort");
    const all = filtered(f);
    const list = sort === "fit" ? all : [...all].sort((a, b) => (sort === "newest" ? 0 : (a.fit ? rank[a.fit] : 3) - (b.fit ? rank[b.fit] : 3)) || time(b) - time(a));
    const size = Math.min(100, Math.max(1, Number(q.get("pageSize")) || list.length || 1));
    const pages = Math.max(1, Math.ceil(list.length / size));
    const page = Math.min(pages, Math.max(1, Number(q.get("page")) || 1));
    return ok({ ...data.matches, filters: f, matches: list.slice((page - 1) * size, page * size), total: list.length, page, pageSize: size, funnel: { ...data.matches.funnel, eligible: list.length } });
  }
  if (p === "/api/jobs") {
    const stage = q.get("stage") === "passed" ? "passed" : "all";
    const term = (q.get("q") ?? "").toLowerCase();
    const page = Math.max(1, Number(q.get("page")) || 1);
    const rows = (data.allJobs as unknown as JobRow[]).filter((r) =>
      (stage === "all" || r.stage !== "blocked") &&
      (!term || `${r.company} ${r.title} ${r.location} ${r.reasons.join(" ")}`.toLowerCase().includes(term)));
    return ok({ total: rows.length, page, pageSize: 50, counts: data.allCounts, jobs: rows.slice((page - 1) * 50, page * 50) });
  }
  // Tailor page, pasted job: keywords from a fixed list in the demo (the real server also asks the AI for every other term).
  if (p === "/api/tailor/keywords" || p === "/api/tailor") {
    const desc = String((body as { description?: string })?.description ?? "");
    if (desc.trim().length < 100) return fail(400, "Paste the job description (at least a few lines).");
    const has = (text: string, k: string) => new RegExp(`(^|[^a-z0-9])${k.toLowerCase().replace(/[.+/]/g, "\\$&")}([^a-z0-9]|$)`, "i").test(text);
    const wanted = DEMO_KEYWORDS.filter((k) => has(desc, k));
    const resume = activeText();
    const kw = { matched: wanted.filter((k) => has(resume, k)), missing: wanted.filter((k) => !has(resume, k)) };
    if (p === "/api/tailor/keywords") return ok({ ...kw, coverage: wanted.length ? kw.matched.length / wanted.length : 0, jobTitle: (body as { title?: string })?.title ?? "This job", minYears: null, ai: false });
    await new Promise((r) => setTimeout(r, 900));
    const extra = (((body as { confirmed?: { skill: string }[] })?.confirmed) ?? []).map((c) => c.skill).filter((x) => kw.missing.includes(x));
    const text = extra.length ? `${resume}\nAdditional skills: ${extra.join(", ")}` : resume;
    const total = wanted.length;
    return ok({ text, flags: [], report: { ...kw, coverage: total ? kw.matched.length / total : 0 }, reportAfter: { matched: [...kw.matched, ...extra], missing: kw.missing.filter((x) => !extra.includes(x)), coverage: total ? (kw.matched.length + extra.length) / total : 0 } });
  }
  const jobMatch = p.match(/^\/api\/jobs\/([^/]+)(\/keywords|\/tailor)?$/);
  if (jobMatch) {
    const id = decodeURIComponent(jobMatch[1]);
    const d = details[id];
    if (!d) return fail(404, "This job isn't in the demo snapshot.");
    if (jobMatch[2] === "/keywords") return ok(d.keywords);
    if (jobMatch[2] === "/tailor") {
      await new Promise((r) => setTimeout(r, 900)); // feel like real work
      return ok(demoTailor(id, ((body as { confirmed?: { skill: string }[] })?.confirmed) ?? []));
    }
    return ok(d.job);
  }
  if (p === "/api/score" && method === "POST") {
    return ok({ eligible: true, reasons: ["demo: scoring runs on the real server"], minYears: null, score: null, fit: null });
  }

  // resumes
  if (p === "/api/resume") {
    const a = resumes.find((r) => r.isActive);
    return ok({ hasResume: !!a, filename: a ? `${a.name} (${a.filename ?? "edited text"})` : null, characters: a?.content.length ?? 0, uploadedAt: a?.updatedAt ?? null });
  }
  if (p === "/api/resumes" && method === "GET" && url.searchParams.get("tailored") === "1") return ok(resumes.filter((r) => r.forJob).map(summary));
  if (p === "/api/resumes" && method === "GET") return ok(resumes.filter((r) => !r.forJob).map(summary)); // job versions show with applications
  if (p === "/api/resumes" && method === "POST") {
    const file = body as Blob | null;
    const decode = (v: string | null) => { try { return decodeURIComponent(v ?? ""); } catch { return v ?? ""; } };
    const filename = decode(headers.get("x-filename"));
    const name = decode(headers.get("x-resume-name")).trim() || filename.replace(/\.[^.]+$/, "") || "My resume";
    if (!(file instanceof Blob)) return fail(400, "No file received");
    let text: string;
    try {
      text = await resumeFileToText(file, filename);
    } catch (err) {
      return fail(400, (err as Error).message);
    }
    if (text.length < 200) return fail(400, "Couldn't read enough text. Is the PDF a scanned image? Try a text-based PDF or a .txt file.");
    // Your upload becomes the active resume right away, and the jobs are rescored against it.
    resumes = resumes.map((r) => ({ ...r, isActive: false }));
    const r = { id: nextResumeId++, name: name.slice(0, 80), filename, content: text, isActive: true, forJob: null as string | null, updatedAt: new Date().toISOString() };
    resumes.push(r);
    rescore(text);
    return ok({ ...summary(r), content: r.content }, 201);
  }
  if (p === "/api/resumes/text" && method === "POST") {
    const b = body as { name: string; content: string; forJob?: string };
    const r = { id: nextResumeId++, name: b.name, filename: null, content: b.content, isActive: false, forJob: b.forJob ?? null, updatedAt: new Date().toISOString() };
    resumes.push(r);
    return ok({ ...summary(r), content: r.content }, 201);
  }
  const resumeMatch = p.match(/^\/api\/resumes\/(\d+)(\/activate|\/pdf)?$/);
  if (resumeMatch) {
    const id = Number(resumeMatch[1]);
    const r = resumes.find((x) => x.id === id);
    if (!r) return fail(404, "not found");
    if (resumeMatch[2] === "/activate") {
      resumes = resumes.map((x) => ({ ...x, isActive: x.id === id }));
      rescore(r.content);
      return ok({ ...summary(r), isActive: true, content: r.content });
    }
    if (resumeMatch[2] === "/pdf") return fail(400, "Use Download PDF (it works in the demo).");
    if (method === "PUT") {
      const b = body as { name: string; content: string };
      Object.assign(r, { name: b.name, content: b.content, updatedAt: new Date().toISOString() });
      if (r.isActive) rescore(r.content);
      return ok({ ...summary(r), content: r.content });
    }
    if (method === "DELETE") {
      if (resumes.length === 1) return fail(400, "Keep at least one resume in the demo.");
      resumes = resumes.filter((x) => x.id !== id);
      if (r.isActive) {
        resumes[0].isActive = true;
        rescore(resumes[0].content);
      }
      return ok({ deleted: id });
    }
    return ok({ ...summary(r), content: r.content });
  }

  // applications
  if (p === "/api/applications" && method === "GET") return ok([...applications].reverse());
  if (p === "/api/applications" && method === "POST") {
    const b = body as Partial<Application>;
    if (applications.some((a) => a.url === b.url)) return fail(409, "This job is already in your tracker");
    const a: Application = {
      id: nextAppId++, company: b.company ?? "", title: b.title ?? "", url: b.url ?? "", source: null, externalId: null,
      status: (b.status as Status) ?? "saved", referralContact: b.referralContact ?? null, notes: null,
      appliedAt: b.status === "applied" ? new Date().toISOString() : null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), resume: null,
    };
    applications.push(a);
    return ok(a, 201);
  }
  // Interview practice: sample questions and feedback (the real ones come from AI, the job and your resume).
  if (p === "/api/interview/skills") return ok({ resume: DEMO_KEYWORDS.filter((k) => new RegExp(`\\b${k.replace(/[.+/]/g, "\\$&")}\\b`, "i").test(activeText())) });
  if (p === "/api/interview/questions") {
    await new Promise((r) => setTimeout(r, 700));
    const b = (body ?? {}) as { skills?: string[]; title?: string; count?: number };
    const skills = b.skills?.length ? b.skills : ["React", "SQL", "APIs"];
    const bank = [
      { question: `How would you explain ${skills[0]} to a teammate who has never used it?`, type: "technical", skill: skills[0], difficulty: "easy" },
      { question: "Tell me about a bug you found before it reached users. What did you do?", type: "behavioral", skill: null, difficulty: "medium" },
      { question: `What's a common performance problem with ${skills[1] ?? skills[0]}, and how do you fix it?`, type: "technical", skill: skills[1] ?? skills[0], difficulty: "medium" },
      { question: "Describe a project you're proud of. What was your part?", type: "behavioral", skill: null, difficulty: "medium" },
      { question: `Design a simple service that uses ${skills[2] ?? skills[0]}. What would you watch out for?`, type: "technical", skill: skills[2] ?? skills[0], difficulty: "hard" },
    ];
    return ok({ questions: bank.slice(0, Math.min(b.count ?? 5, 5)), context: { title: b.title ?? "Software engineer", company: null, description: null, skills: b.skills ?? [] } });
  }
  if (p === "/api/interview/grade") {
    await new Promise((r) => setTimeout(r, 800));
    const answer = String((body as { answer?: string })?.answer ?? "");
    const score = answer.length > 300 ? 4 : answer.length > 80 ? 3 : 2;
    return ok({
      score, verdict: score >= 4 ? "Solid answer (sample feedback in the demo)." : "A good start (sample feedback in the demo).",
      strengths: ["Answers the question directly"], improve: score >= 4 ? ["Add one number or result to close the story"] : ["Give a concrete example from a project", "Explain why, not only what"],
      betterAnswer: "1. One-line answer.\n2. A real example from your resume.\n3. What you did and why.\n4. The result.", followUp: "What would you do differently next time?",
    });
  }
  if (p === "/api/interview/prep") return handle(new URL("/api/applications/0/prep", url.origin), "POST", body, headers);
  // Interview prep: a sample (the real one is made by AI from the job description and your resume).
  const prepMatch = p.match(/^\/api\/applications\/(\d+)\/prep$/);
  if (prepMatch) {
    const id = Number(prepMatch[1]);
    if (method === "POST") demoPreps.add(id);
    if (!demoPreps.has(id)) return new Response(JSON.stringify({ error: "No prep yet" }), { status: 404, headers: { "Content-Type": "application/json" } });
    return ok({
      role: "Builds and runs backend services for a large marketplace platform (sample prep: the real one is made by AI from the job and your resume).",
      requirements: [
        { skill: "Java or TypeScript services", evidence: "Built REST APIs in Node.js and TypeScript", strength: "strong" },
        { skill: "AWS", evidence: "Deployed services on AWS (Lambda, S3)", strength: "some" },
        { skill: "Distributed systems", evidence: null, strength: "gap" },
      ],
      technical: [
        { question: "Design a rate limiter for a public API.", tip: "Start with token bucket; mention where you'd store counters (Redis) and how you'd test it." },
        { question: "How do you make an API endpoint idempotent?", tip: "Idempotency keys; tie it to the REST APIs on your resume." },
      ],
      behavioral: [
        { question: "Tell me about a time you disagreed with a teammate.", story: "Built REST APIs in Node.js and TypeScript" },
        { question: "Tell me about a time you failed.", story: null },
      ],
      review: [{ topic: "Distributed systems basics", why: "Named in the job; not on the resume. Review consistency, retries and queues." }],
      ask: ["What does a typical first project look like for a new grad on this team?", "How is on-call shared?", "How do you measure success in the first 90 days?"],
      hadDescription: true,
      createdAt: new Date().toISOString(),
    });
  }
  const appMatch = p.match(/^\/api\/applications\/(\d+)$/);
  if (appMatch && method === "PATCH") {
    const a = applications.find((x) => x.id === Number(appMatch[1]));
    if (!a) return fail(404, "not found");
    const status = (body as { status: Status }).status;
    Object.assign(a, { status, updatedAt: new Date().toISOString(), appliedAt: status === "applied" ? a.appliedAt ?? new Date().toISOString() : a.appliedAt });
    return ok(a);
  }

  // profile, referrals
  if (p === "/api/profile") {
    if (method === "PUT") profile = { ...(body as typeof profile) };
    return ok(profile);
  }
  if (p === "/api/ats") {
    return ok({ score: 74, matched: ["React", "TypeScript", "Node.js"], missing: ["GraphQL"], checks: [
      { id: "keywords", label: "Job keywords", status: "warn", detail: "Has 3 of the job's 4 keywords (75%). Missing: GraphQL. Add only the ones you've really used." },
      { id: "title", label: "Job title on your resume", status: "pass", detail: "\"Software Engineer\" appears on your resume." },
      { id: "contact", label: "Contact details", status: "pass", detail: "Email, phone and LinkedIn are at the top." },
      { id: "headings", label: "Standard section headings", status: "pass", detail: "Found 4 standard sections." },
      { id: "dates", label: "Dates", status: "pass", detail: "3 dated entries, all as Mon YYYY." },
      { id: "metrics", label: "Bullets with numbers", status: "warn", detail: "2 of 7 bullets have a number (29%). Aim for 40%+: users, %, time saved, data size, team size. Only real numbers." },
      { id: "verbs", label: "Strong action verbs", status: "warn", detail: "1 bullet starts weakly, e.g. \"Worked on the checkout flow\". Start with what you did: Built, Designed, Reduced, Led…" },
      { id: "length", label: "Length", status: "pass", detail: "430 words, about one page." },
      { id: "parse", label: "ATS can read the PDF", status: "pass", detail: "Reads back cleanly as text, in order. 1 page." },
    ] });
  }
  if (p === "/api/bullets") {
    return ok({ dropped: 1, suggestions: [
      { original: "Worked on the checkout flow in React", improved: "Rebuilt the checkout flow in React", why: "stronger verb" },
    ] });
  }
  if (p === "/api/profile/work-history/from-resume") {
    return ok({ workHistory: [
      { title: "Software Engineer", company: "Demo Labs", start: "2025-06", end: "", current: true },
      { title: "Software Engineering Intern", company: "Sample Corp", start: "2024-05", end: "2024-08", current: false },
    ] });
  }
  if (p === "/api/connections") return ok({ count: 3, importedAt: now });
  if (p === "/api/referrals") {
    const company = q.get("company") ?? "";
    const sample = company && company.length % 2 === 0
      ? [{ firstName: "Jordan", lastName: "Lee", url: null, email: null, company, position: "Software Engineer (sample contact)", connectedOn: null }]
      : [];
    return ok({ company, connections: sample });
  }
  if (p === "/api/answers") return ok({ answers: [] });

  return fail(404, `The demo doesn't support ${method} ${p}`);
}

// Score the starting list the same way, so labels don't jump when a visitor uploads a resume.
rescore(data.resume);

// ---- live jobs from the serverless collector ----
let realFetch: typeof fetch = (...args) => fetch(...args);
let liveLoad: Promise<boolean> | null = null;

function useData(next: DemoData) {
  data = next;
  matches = next.matches.matches as unknown as Match[];
  details = next.details as unknown as Details;
  rescore(activeText()); // keep scoring against whatever resume the visitor is using
}

// Asks /api/demo-live for fresh jobs. Vercel's CDN usually answers instantly from its 10-minute cache;
// a cold run collects from the job boards (up to ~40 s). On any failure the snapshot stays.
// fresh=true (Run collector) asks for a new collection: the URL changes every minute, so Vercel's CDN
// serves a cached copy for at most 1 minute (the rate limit), then runs the collector again.
function fetchLive(fresh = false): Promise<boolean> {
  const url = fresh ? `/api/demo-live?m=${Math.floor(Date.now() / 60_000)}` : "/api/demo-live";
  liveLoad = realFetch(url)
    .then((res) => (res.ok ? res.json() : null))
    .then((live) => {
      if (!live || !live.matches) return false;
      useData(live as DemoData);
      return true;
    })
    .catch(() => false);
  return liveLoad;
}
const wait = (ms: number) => new Promise<false>((r) => setTimeout(() => r(false), ms));

// Replaces fetch for /api/* requests only; everything else (fonts, links) goes to the network as usual.
export function installDemo() {
  realFetch = window.fetch.bind(window);
  void fetchLive(); // start fetching live jobs right away; the page shows the snapshot until they arrive
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url, window.location.origin);
    if (!url.pathname.startsWith("/api/") || url.pathname === "/api/demo-live") return realFetch(input, init);
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown = init?.body ?? null; // a File for uploads
    if (typeof init?.body === "string") {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    await new Promise((r) => setTimeout(r, 120)); // a little realistic delay
    return handle(url, method, body, new Headers(init?.headers));
  };
}
