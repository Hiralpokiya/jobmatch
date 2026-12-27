// Public demo mode (VITE_DEMO=true): answers every /api/... request inside the browser
// from a snapshot of real public job postings and a fictional resume. No server, no database,
// no OpenAI. Anything a visitor changes lives in memory and resets on refresh.
import data from "./demo-data.json";
import type { Application, FilterOptions, JobRow, Match, Status } from "../types";

type Json = object; // any JSON-able value
const ok = (body: Json, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const fail = (status: number, error: string) => ok({ error }, status);

const matches = data.matches.matches as unknown as Match[];
const details = data.details as unknown as Record<string, { job: Record<string, unknown>; keywords: { matched: string[]; missing: string[]; coverage: number } }>;
const now = new Date().toISOString();

// ---- things a visitor can change (in memory) ----
let applications: Application[] = [
  sampleApp(1, matches[0], "referral_asked", "Jordan Lee (sample contact)"),
  sampleApp(2, matches[1], "applied"),
  sampleApp(3, matches[2], "saved"),
].filter(Boolean) as Application[];
let nextAppId = 10;

function sampleApp(id: number, m: Match | undefined, status: Status, referralContact: string | null = null): Application | null {
  if (!m) return null;
  return {
    id, company: m.company, title: m.title, url: m.url, source: null, externalId: null, status, referralContact,
    notes: null, appliedAt: status === "applied" ? now : null, createdAt: now, updatedAt: now,
  };
}

let resumes = [
  { id: 1, name: "Full-stack (sample)", filename: "Alex_Rivera_Resume.pdf" as string | null, content: data.resume, isActive: true, forJob: null as string | null, updatedAt: now },
];
let nextResumeId = 2;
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
  return matches.filter((m) =>
    f.levels.includes(m.level) &&
    f.workTypes.includes(m.workType) &&
    (f.roleMode === "show" ? f.roles.includes(m.role) : !f.roles.includes(m.role)) &&
    (!cutoff || (m.postedAt && new Date(m.postedAt).getTime() >= cutoff)),
  );
}

// ---- "tailoring" in the demo: put the job's skills first, add only what the visitor confirmed ----
function demoTailor(id: string, confirmed: { skill: string }[]) {
  const kw = details[id]?.keywords ?? { matched: [], missing: [], coverage: 0 };
  const extra = confirmed.map((c) => c.skill).filter((s) => kw.missing.includes(s));
  let text = data.resume;
  if (extra.length) text = text.replace(/(Tools: [^\n]*)/, `$1, ${extra.join(", ")}`);
  const job = details[id]?.job as { title?: string; company?: string } | undefined;
  text = text.replace(
    /SUMMARY\n[^\n]*/,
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

async function handle(url: URL, method: string, body: unknown): Promise<Response> {
  const p = url.pathname;
  const q = url.searchParams;

  if (p === "/api/matches") {
    const f = parseFilters(q);
    const list = filtered(f);
    return ok({ ...data.matches, filters: f, matches: list, funnel: { ...data.matches.funnel, eligible: list.length } });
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
  if (p === "/api/resumes" && method === "GET") return ok(resumes.map(summary));
  if (p === "/api/resumes" && method === "POST") return fail(400, "Uploading files is turned off in the demo. Try editing the sample resume instead.");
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
      return ok({ ...summary(r), isActive: true, content: r.content });
    }
    if (resumeMatch[2] === "/pdf") return fail(400, "Use Download PDF (it works in the demo).");
    if (method === "PUT") {
      const b = body as { name: string; content: string };
      Object.assign(r, { name: b.name, content: b.content, updatedAt: new Date().toISOString() });
      return ok({ ...summary(r), content: r.content });
    }
    if (method === "DELETE") {
      if (resumes.length === 1) return fail(400, "Keep at least one resume in the demo.");
      resumes = resumes.filter((x) => x.id !== id);
      if (r.isActive) resumes[0].isActive = true;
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
      appliedAt: b.status === "applied" ? new Date().toISOString() : null, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    applications.push(a);
    return ok(a, 201);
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
    if (method === "PUT") profile = { ...(body as Record<string, string>) };
    return ok(profile);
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

// Replaces fetch for /api/* requests only; everything else (fonts, links) goes to the network as usual.
export function installDemo() {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input.toString() : input.url, window.location.origin);
    if (!url.pathname.startsWith("/api/")) return realFetch(input, init);
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown = null;
    if (typeof init?.body === "string") {
      try { body = JSON.parse(init.body); } catch { body = init.body; }
    }
    await new Promise((r) => setTimeout(r, 120)); // a little realistic delay
    return handle(url, method, body);
  };
}
