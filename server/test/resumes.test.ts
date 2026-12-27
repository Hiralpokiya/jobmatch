import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import type { ApplicationsStore } from "../src/applications.js";
import type { Resume, ResumeStore } from "../src/resumes.js";

// In-memory stand-in for Postgres, with the same "only one active" rule.
function memoryResumes(): ResumeStore {
  const rows: Resume[] = [];
  let nextId = 1;
  const now = () => new Date().toISOString();
  return {
    async list() {
      return rows.map(({ content: _c, ...s }) => s);
    },
    async get(id) {
      return rows.find((r) => r.id === id) ?? null;
    },
    async create(name, filename, content, forJob = null) {
      const r: Resume = { id: nextId++, name, filename, content, characters: content.length, isActive: !rows.some((x) => x.isActive), forJob, updatedAt: now() };
      rows.push(r);
      return r;
    },
    async update(id, name, content) {
      const r = rows.find((x) => x.id === id);
      if (!r) return null;
      Object.assign(r, { name, content, characters: content.length, updatedAt: now() });
      return r;
    },
    async forJob(jobId) {
      const r = [...rows].reverse().find((x) => x.forJob === jobId);
      if (!r) return null;
      const { content: _c, ...summary } = r;
      return summary;
    },
    async remove(id) {
      const i = rows.findIndex((x) => x.id === id);
      return i === -1 ? null : rows.splice(i, 1)[0];
    },
    async activate(id) {
      const r = rows.find((x) => x.id === id);
      if (!r) return null;
      rows.forEach((x) => (x.isActive = false));
      r.isActive = true;
      return r;
    },
  };
}

const noApps = {} as ApplicationsStore; // these tests never touch applications

// Every test writes to its own temp folder, never to the real server/resume.txt.
async function setup() {
  const dir = await mkdtemp(join(tmpdir(), "jobmatch-"));
  const resumeFile = pathToFileURL(join(dir, "resume.txt"));
  const app = createApp(undefined, undefined, resumeFile, noApps, memoryResumes());
  return { app, resumeFile };
}

async function call(app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const isText = typeof body === "string";
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body === undefined ? headers : { "Content-Type": isText ? "application/octet-stream" : "application/json", ...headers },
      body: body === undefined ? undefined : isText ? body : JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

const RESUME_A = "Full-stack engineer. React, TypeScript, Node.js, PostgreSQL. ".repeat(6).trim(); // uploads are trimmed
const RESUME_B = "Data engineer. Python, SQL, Airflow, dbt, Spark pipelines. ".repeat(6).trim();

const upload = (app: ReturnType<typeof createApp>, name: string, text: string) =>
  call(app, "POST", "/api/resumes", text, { "X-Filename": `${name}.txt`, "X-Resume-Name": name });

describe("resumes API", () => {
  it("first upload becomes active and is copied to resume.txt", async () => {
    const { app, resumeFile } = await setup();
    const res = await upload(app, "Full-stack", RESUME_A);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 1, name: "Full-stack", isActive: true });
    expect(await readFile(resumeFile, "utf8")).toBe(RESUME_A);
  });

  it("second upload is not active until you activate it", async () => {
    const { app, resumeFile } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    const second = await upload(app, "Data", RESUME_B);
    expect(second.body.isActive).toBe(false);
    expect(await readFile(resumeFile, "utf8")).toBe(RESUME_A);

    const activated = await call(app, "POST", "/api/resumes/2/activate");
    expect(activated.body.isActive).toBe(true);
    expect(await readFile(resumeFile, "utf8")).toBe(RESUME_B);
    const list = await call(app, "GET", "/api/resumes");
    expect(list.body.filter((r: Resume) => r.isActive)).toHaveLength(1);
  });

  it("editing the active resume updates resume.txt", async () => {
    const { app, resumeFile } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    const edited = RESUME_A + " Added: Docker.";
    const res = await call(app, "PUT", "/api/resumes/1", { name: "Full-stack v2", content: edited });
    expect(res.body.name).toBe("Full-stack v2");
    expect(await readFile(resumeFile, "utf8")).toBe(edited);
  });

  it("rejects text that's too short", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    expect((await call(app, "PUT", "/api/resumes/1", { name: "x", content: "too short" })).status).toBe(400);
    expect((await upload(app, "Tiny", "hello")).status).toBe(400);
  });

  it("deleting the active resume removes resume.txt", async () => {
    const { app, resumeFile } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    expect((await call(app, "DELETE", "/api/resumes/1")).status).toBe(200);
    await expect(readFile(resumeFile, "utf8")).rejects.toThrow();
  });

  it("404 for a missing id, 400 for a bad id", async () => {
    const { app } = await setup();
    expect((await call(app, "GET", "/api/resumes/9")).status).toBe(404);
    expect((await call(app, "POST", "/api/resumes/abc/activate")).status).toBe(400);
  });
});

describe("tailored versions and PDFs", () => {
  it("saves a version for a job and serves any resume as a PDF", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    const saved = await call(app, "POST", "/api/resumes/text", { name: "Stripe - SWE", content: RESUME_A, forJob: "greenhouse:42" });
    expect(saved.body).toMatchObject({ id: 2, forJob: "greenhouse:42", isActive: false });

    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/resumes/2/pdf`);
      expect(res.headers.get("content-type")).toBe("application/pdf");
      expect(res.headers.get("x-filename")).toBe("Fullstack_Engineer_React_Resume.pdf"); // first words of line 1
      const bytes = Buffer.from(await res.arrayBuffer());
      expect(bytes.subarray(0, 4).toString()).toBe("%PDF");
    } finally {
      server.close();
    }
  });
});
