import { describe, expect, it } from "vitest";
import { inResume, parsePrep, type Prep, type PrepStore } from "../src/prep.js";
import { createApp } from "../src/server.js";
import { memoryResumes, testDeps } from "./helpers.js";
import type { Application } from "../src/applications.js";

const RESUME = `Hiral Pokiya
Software Engineer, Why So Silver Inc.
- Built full-stack features in React and Node.js, reviewing PRs and checking API responses.
- Designed a PostgreSQL data warehouse with a Medallion architecture (bronze/silver/gold).`;

const AI = {
  role: "Builds data pipelines for analytics.",
  requirements: [
    { skill: "PostgreSQL", evidence: "Designed a PostgreSQL data warehouse with a Medallion architecture", strength: "strong" },
    { skill: "React", evidence: "built full-stack features in react and node.js", strength: "strong" },   // case differs: still a real quote
    { skill: "Kafka", evidence: "Ran Kafka clusters at scale for 3 years", strength: "strong" },            // invented: must become a gap
    { skill: "Spark", evidence: null, strength: "some" },
  ],
  technical: [{ question: "How would you model slowly changing dimensions?", tip: "Use your Medallion warehouse project." }],
  behavioral: [
    { question: "Tell me about a time you caught a bug before release.", story: "reviewing PRs and checking API responses" },
    { question: "Tell me about leading a team.", story: "Led a team of 12 engineers" },                      // invented
  ],
  review: [{ topic: "Kafka", why: "Named in the job, not on your resume." }],
  ask: ["What does the data team's on-call look like?"],
};

describe("interview prep: the honesty check", () => {
  it("recognises real quotes despite case, punctuation and line breaks", () => {
    expect(inResume("Built full-stack features in React and\nNode.js", RESUME)).toBe(true);
    expect(inResume("Led a team of 12 engineers", RESUME)).toBe(false);
    expect(inResume("", RESUME)).toBe(false);
  });

  it("turns made-up experience into gaps", () => {
    const p = parsePrep("```json\n" + JSON.stringify(AI) + "\n```", RESUME, true);
    expect(p.requirements.map((r) => `${r.skill}:${r.strength}`)).toEqual(["PostgreSQL:strong", "React:strong", "Kafka:gap", "Spark:gap"]);
    expect(p.requirements[2].evidence).toBeNull();
    expect(p.behavioral.map((b) => b.story)).toEqual(["reviewing PRs and checking API responses", null]);
    expect(p.technical).toHaveLength(1);
    expect(p.ask).toEqual(["What does the data team's on-call look like?"]);
  });

  it("says so when the AI's answer isn't JSON", () => {
    expect(() => parsePrep("Sure! Here's your prep...", RESUME, true)).toThrow(/expected format/);
  });
});

// ---- through the API ----
function memoryPrep(): PrepStore & { rows: Map<number, Prep> } {
  const rows = new Map<number, Prep>();
  return { rows, get: async (id) => rows.get(id) ?? null, save: async (id, p) => { rows.set(id, p); } };
}
const app1: Application = { id: 5, company: "Acme", title: "Data Engineer", url: "https://x/5", source: "greenhouse", externalId: "77", status: "interview", referralContact: null, notes: null, appliedAt: null, createdAt: "", updatedAt: "", resume: null };

async function setup(opts: { resume?: boolean; chat?: boolean } = {}) {
  const resumes = memoryResumes();
  if (opts.resume !== false) { const r = await resumes.create("Main", null, RESUME); await resumes.activate(r.id); }
  const prompts: string[] = [];
  const store = memoryPrep();
  const app = createApp({
    ...testDeps(),
    resumes: () => resumes,
    prep: () => store,
    applications: () => ({ list: async () => [app1], create: async () => { throw new Error("x"); }, updateStatus: async () => null, attachResume: async () => null }),
    lookupJob: async (id) => (id === "greenhouse:77" ? { source: "greenhouse", externalId: "77", company: "Acme", title: "Data Engineer", location: "", remote: false, url: "", description: "We need PostgreSQL, Kafka and Spark. ".repeat(10), postedAt: null } : null),
    chat: () => (opts.chat === false ? null : async (_system: string, user: string) => { prompts.push(user); return JSON.stringify(AI); }),
  });
  return { app, prompts, store };
}
async function call(app: ReturnType<typeof createApp>, method: string, path: string) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe("interview prep API", () => {
  it("makes a prep from the job description and your resume, and keeps it", async () => {
    const { app, prompts, store } = await setup();
    expect((await call(app, "GET", "/api/applications/5/prep")).status).toBe(404);
    const made = await call(app, "POST", "/api/applications/5/prep");
    expect(made.status).toBe(200);
    expect(made.body).toMatchObject({ role: "Builds data pipelines for analytics.", hadDescription: true });
    expect(made.body.requirements.find((r: { skill: string }) => r.skill === "Kafka").strength).toBe("gap");
    expect(prompts[0]).toContain("We need PostgreSQL, Kafka and Spark.");
    expect(prompts[0]).toContain("Medallion architecture");
    expect(store.rows.get(5)).toBeTruthy();
    expect((await call(app, "GET", "/api/applications/5/prep")).body.role).toBe("Builds data pipelines for analytics.");
  });

  it("explains what's missing", async () => {
    expect((await call((await setup()).app, "POST", "/api/applications/99/prep")).status).toBe(404);       // not your application
    expect((await call((await setup()).app, "POST", "/api/applications/abc/prep")).status).toBe(400);
    expect((await call((await setup({ chat: false })).app, "POST", "/api/applications/5/prep")).status).toBe(503);
  });
});
