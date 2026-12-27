import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import type { ApplicationsStore } from "../src/applications.js";
import type { ResumeStore } from "../src/resumes.js";
import { sameCompany, type Connection, type ConnectionStore } from "../src/connections.js";
import type { Job } from "../src/models.js";

const RESUME = "TEST PERSON\nSKILLS\nTypeScript, Node.js, PostgreSQL\nEXPERIENCE\n• Built REST APIs in Node.js.\n".padEnd(260, " ");
const JOB: Job = {
  source: "greenhouse", externalId: "42", company: "Stripe", title: "Software Engineer",
  location: "Seattle, WA", remote: false, url: "https://x", description: "We use TypeScript, React and PostgreSQL.", postedAt: null,
};

function memoryConnections(): ConnectionStore {
  let rows: Connection[] = [];
  return {
    async replaceAll(r) { rows = r; return r.length; },
    async atCompany(company) { return rows.filter((c) => sameCompany(c.company, company)); },
    async summary() { return { count: rows.length, importedAt: rows.length ? "2026-12-26T00:00:00.000Z" : null }; },
  };
}

async function setup(withKey = true) {
  const dir = await mkdtemp(join(tmpdir(), "jobmatch-"));
  const resumeFile = pathToFileURL(join(dir, "resume.txt"));
  await writeFile(resumeFile, RESUME);
  return createApp(undefined, undefined, resumeFile, {} as ApplicationsStore, {} as ResumeStore, {
    lookupJob: async (id) => (id === "greenhouse:42" ? JOB : null),
    chat: () => (withKey ? async () => "TEST PERSON\n• Built REST APIs in Node.js with React." : null),
    connections: memoryConnections(),
  });
}

async function call(app: ReturnType<typeof createApp>, method: string, path: string, body?: string) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method, body, headers: body ? { "Content-Type": "text/csv" } : {},
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe("resume match + tailoring routes", () => {
  it("keywords: matched and missing skills for a job", async () => {
    const res = await call(await setup(), "GET", `/api/jobs/${encodeURIComponent("greenhouse:42")}/keywords`);
    expect(res.body).toEqual({ matched: ["TypeScript", "PostgreSQL"], missing: ["React"], coverage: 0.67, jobTitle: "Software Engineer", minYears: null });
  });

  it("returns one job with its description", async () => {
    const res = await call(await setup(), "GET", `/api/jobs/${encodeURIComponent("greenhouse:42")}`);
    expect(res.body).toMatchObject({ id: "greenhouse:42", title: "Software Engineer", description: "We use TypeScript, React and PostgreSQL." });
  });

  it("404 for a job that isn't loaded", async () => {
    expect((await call(await setup(), "GET", "/api/jobs/nope/keywords")).status).toBe(404);
  });

  it("tailor: returns text and flags an added skill", async () => {
    const res = await call(await setup(), "POST", `/api/jobs/${encodeURIComponent("greenhouse:42")}/tailor`);
    expect(res.status).toBe(200);
    expect(res.body.flags).toEqual(['Skill "React" isn\'t in your resume']);
  });

  it("tailor: a skill you confirmed isn't flagged; one you didn't confirm can't be sneaked in", async () => {
    const app = await setup();
    const post = async (confirmed: unknown) => {
      const server = app.listen(0);
      const { port } = server.address() as { port: number };
      try {
        const r = await fetch(`http://127.0.0.1:${port}/api/jobs/${encodeURIComponent("greenhouse:42")}/tailor`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed }),
        });
        return r.json();
      } finally {
        server.close();
      }
    };
    expect((await post([{ skill: "React", note: "class project" }])).flags).toEqual([]);
    // "Kubernetes" isn't in this job's missing list, so it's ignored and React stays flagged
    expect((await post([{ skill: "Kubernetes" }])).flags).toEqual(['Skill "React" isn\'t in your resume']);
  });

  it("tailor without an OpenAI key explains what to do", async () => {
    const res = await call(await setup(false), "POST", `/api/jobs/${encodeURIComponent("greenhouse:42")}/tailor`);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/OPENAI_API_KEY/);
  });
});

describe("referral routes", () => {
  const CSV = "Notes:\n\nFirst Name,Last Name,URL,Email Address,Company,Position,Connected On\nAna,Lee,https://linkedin.com/in/ana,,\"Stripe, Inc.\",Software Engineer,01 Jan 2026\nBo,Kim,,,Ramp,Designer,02 Jan 2026\n";

  it("imports connections and finds people at a company", async () => {
    const app = await setup();
    expect((await call(app, "POST", "/api/connections", CSV)).body).toEqual({ imported: 2 });
    expect((await call(app, "GET", "/api/connections")).body.count).toBe(2);
    const res = await call(app, "GET", "/api/referrals?company=Stripe");
    expect(res.body.connections.map((c: Connection) => c.firstName)).toEqual(["Ana"]);
  });

  it("rejects a file that isn't the LinkedIn export", async () => {
    expect((await call(await setup(), "POST", "/api/connections", "a,b\n1,2")).status).toBe(400);
  });
});
