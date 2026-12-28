import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import type { ApplicationsStore } from "../src/applications.js";
import type { Resume } from "../src/resumes.js";
import { memoryResumes, testDeps } from "./helpers.js";

const noApps = {} as ApplicationsStore; // these tests never touch applications

async function setup() {
  const store = memoryResumes();
  const app = createApp({ ...testDeps(), applications: () => noApps, resumes: () => store });
  return { app };
}

// The resume used for matching, as GET /api/resume reports it.
const matching = async (app: ReturnType<typeof createApp>) => (await call(app, "GET", "/api/resume")).body;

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
  it("first upload becomes active and is used for matching", async () => {
    const { app } = await setup();
    const res = await upload(app, "Full-stack", RESUME_A);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ id: 1, name: "Full-stack", isActive: true });
    expect(await matching(app)).toMatchObject({ hasResume: true, characters: RESUME_A.length });
  });

  it("second upload is not active until you activate it", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    const second = await upload(app, "Data", RESUME_B);
    expect(second.body.isActive).toBe(false);
    expect((await matching(app)).filename).toMatch(/^Full-stack/);

    const activated = await call(app, "POST", "/api/resumes/2/activate");
    expect(activated.body.isActive).toBe(true);
    expect((await matching(app)).filename).toMatch(/^Data/);
    const list = await call(app, "GET", "/api/resumes");
    expect(list.body.filter((r: Resume) => r.isActive)).toHaveLength(1);
  });

  it("editing the active resume changes what is matched", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    const edited = RESUME_A + " Added: Docker.";
    const res = await call(app, "PUT", "/api/resumes/1", { name: "Full-stack v2", content: edited });
    expect(res.body.name).toBe("Full-stack v2");
    expect((await matching(app)).characters).toBe(edited.length);
  });

  it("rejects text that's too short", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    expect((await call(app, "PUT", "/api/resumes/1", { name: "x", content: "too short" })).status).toBe(400);
    expect((await upload(app, "Tiny", "hello")).status).toBe(400);
  });

  it("deleting the active resume leaves nothing to match with", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    expect((await call(app, "DELETE", "/api/resumes/1")).status).toBe(200);
    expect((await matching(app)).hasResume).toBe(false);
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

  it("lists only resumes you uploaded, not versions made for one job", async () => {
    const { app } = await setup();
    await upload(app, "Full-stack", RESUME_A);
    await call(app, "POST", "/api/resumes/text", { name: "Stripe version", content: RESUME_B, forJob: "greenhouse:9" });
    const list = await call(app, "GET", "/api/resumes");
    expect(list.body.map((r: Resume) => r.name)).toEqual(["Full-stack"]);
  });

  it("keeps at most 5 uploaded resumes (job versions don't count)", async () => {
    const { app } = await setup();
    for (let i = 1; i <= 5; i++) expect((await upload(app, `R${i}`, RESUME_A)).status).toBe(201);
    const sixth = await upload(app, "R6", RESUME_A);
    expect(sixth.status).toBe(400);
    expect(sixth.body.error).toMatch(/up to 5 resumes/);
    expect((await call(app, "POST", "/api/resumes/text", { name: "R6", content: RESUME_A })).status).toBe(400);
    expect((await call(app, "POST", "/api/resumes/text", { name: "Job version", content: RESUME_B, forJob: "greenhouse:9" })).status).toBe(201);
    await call(app, "DELETE", "/api/resumes/1");
    expect((await upload(app, "R6", RESUME_A)).status).toBe(201);
  });

  it("a version made for one job never becomes the active resume", async () => {
    const { app } = await setup();
    const v = await call(app, "POST", "/api/resumes/text", { name: "Job version", content: RESUME_B, forJob: "greenhouse:9" });
    expect(v.body.isActive).toBe(false);
  });
});
