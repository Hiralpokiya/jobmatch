import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import { memoryResumes, testDeps } from "./helpers.js";
import { DuplicateError, type Application, type ApplicationsStore } from "../src/applications.js";

// An in-memory store that behaves like Postgres (unique url, ids that count up).
function memoryStore(): ApplicationsStore {
  const rows: Application[] = [];
  let nextId = 1;
  return {
    async list() {
      return [...rows].reverse();
    },
    async create(a) {
      if (rows.some((r) => r.url === a.url)) throw new DuplicateError("This job is already in your tracker");
      const now = new Date().toISOString();
      const status = a.status ?? "saved";
      const row: Application = {
        id: nextId++, company: a.company, title: a.title, url: a.url,
        source: a.source ?? null, externalId: a.externalId ?? null, status,
        referralContact: a.referralContact ?? null, notes: a.notes ?? null,
        appliedAt: status === "applied" ? now : null, createdAt: now, updatedAt: now, resume: null,
      };
      rows.push(row);
      return row;
    },
    async updateStatus(id, status) {
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      row.status = status;
      if (status === "applied" && !row.appliedAt) row.appliedAt = new Date().toISOString();
      return row;
    },
    async attachResume(id, resumeId) {
      const row = rows.find((r) => r.id === id);
      if (!row) return null;
      row.resume = { id: resumeId, name: `resume ${resumeId}` };
      return row;
    },
  };
}

async function call(app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

const appWith = (store = memoryStore()) => createApp({ ...testDeps(), applications: () => store });
const job = { company: "Robinhood", title: "Software Engineer", url: "https://boards.greenhouse.io/robinhood/jobs/1" };

describe("applications API", () => {
  it("starts empty", async () => {
    expect(await call(appWith(), "GET", "/api/applications")).toEqual({ status: 200, body: [] });
  });

  it("saves a job as 'saved' by default", async () => {
    const res = await call(appWith(), "POST", "/api/applications", job);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 1, company: "Robinhood", status: "saved", appliedAt: null });
  });

  it("rejects missing fields", async () => {
    const res = await call(appWith(), "POST", "/api/applications", { company: "Robinhood" });
    expect(res.status).toBe(400);
  });

  it("rejects a status that isn't a board column", async () => {
    const res = await call(appWith(), "POST", "/api/applications", { ...job, status: "aplied" });
    expect(res.status).toBe(400);
  });

  it("returns 409 when the same posting is saved twice", async () => {
    const app = appWith();
    await call(app, "POST", "/api/applications", job);
    expect((await call(app, "POST", "/api/applications", job)).status).toBe(409);
  });

  // ---- these test YOUR PATCH route ----
  it("PATCH moves a card and stamps appliedAt", async () => {
    const app = appWith();
    await call(app, "POST", "/api/applications", job);
    const res = await call(app, "PATCH", "/api/applications/1", { status: "applied" });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("applied");
    expect(res.body.appliedAt).not.toBeNull();
  });

  it("PATCH rejects a bad status", async () => {
    const app = appWith();
    await call(app, "POST", "/api/applications", job);
    expect((await call(app, "PATCH", "/api/applications/1", { status: "hired!!" })).status).toBe(400);
  });

  it("PATCH rejects a bad id", async () => {
    expect((await call(appWith(), "PATCH", "/api/applications/abc", { status: "applied" })).status).toBe(400);
  });

  it("PATCH returns 404 for an id that doesn't exist", async () => {
    expect((await call(appWith(), "PATCH", "/api/applications/999", { status: "applied" })).status).toBe(404);
  });
});

describe("resume used for an application", () => {
  const RESUME = "Software engineer. React, TypeScript, Node.js, PostgreSQL, Docker. ".repeat(5);
  const applied = { ...job, source: "greenhouse", externalId: "1", status: "applied" };

  it("records the version tailored for that job", async () => {
    const resumes = memoryResumes();
    await resumes.create("Main", null, RESUME);
    const tailored = await resumes.create("Robinhood version", null, RESUME + " Tailored.", "greenhouse:1");
    const app = createApp({ ...testDeps(), applications: () => memoryStore(), resumes: () => resumes });
    const res = await call(app, "POST", "/api/applications", applied);
    expect(res.body.resume.id).toBe(tailored.id);
  });

  it("otherwise keeps a copy of the active resume, so later edits don't change it", async () => {
    const resumes = memoryResumes();
    await resumes.create("Main", null, RESUME);
    const app = createApp({ ...testDeps(), applications: () => memoryStore(), resumes: () => resumes });
    const res = await call(app, "POST", "/api/applications", applied);
    const copy = await resumes.get(res.body.resume.id);
    expect(copy).toMatchObject({ name: "Main", content: RESUME, forJob: "greenhouse:1", isActive: false });
    await resumes.update(1, "Main", RESUME + " edited");
    expect((await resumes.get(copy!.id))!.content).toBe(RESUME);
  });

  it("records it when a saved job is moved to Applied, not before", async () => {
    const resumes = memoryResumes();
    await resumes.create("Main", null, RESUME);
    const app = createApp({ ...testDeps(), applications: () => memoryStore(), resumes: () => resumes });
    const saved = await call(app, "POST", "/api/applications", { ...applied, status: "saved" });
    expect(saved.body.resume).toBeNull();
    const moved = await call(app, "PATCH", `/api/applications/${saved.body.id}`, { status: "applied" });
    expect(moved.body.resume).not.toBeNull();
  });
});
