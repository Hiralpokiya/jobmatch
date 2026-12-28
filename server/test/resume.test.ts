import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import { memoryResumes, testDeps } from "./helpers.js";

const LONG_TEXT = "Software engineer with React, TypeScript, Node.js and PostgreSQL experience. ".repeat(5);

function setup() {
  const store = memoryResumes();
  return createApp({ ...testDeps(), resumes: () => store });
}

async function call(app: ReturnType<typeof createApp>, method: string, path: string, body?: string, filename = "resume.txt") {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/octet-stream", "X-Filename": filename, "X-Resume-Name": "Main" } : {},
      body,
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe("resume used for matching", () => {
  it("reports no resume before upload, then the active one", async () => {
    const app = setup();
    expect((await call(app, "GET", "/api/resume")).body.hasResume).toBe(false);
    expect((await call(app, "POST", "/api/resumes", LONG_TEXT, "my_resume.txt")).status).toBe(201);
    const status = (await call(app, "GET", "/api/resume")).body;
    expect(status).toMatchObject({ hasResume: true, filename: "Main (my_resume.txt)" });
    expect(status.uploadedAt).toBeTruthy();
  });

  it("rejects files that are too short to be a resume", async () => {
    const { status, body } = await call(setup(), "POST", "/api/resumes", "too short");
    expect(status).toBe(400);
    expect(body.error).toMatch(/scanned image|too short|enough text/i);
  });

  it("rejects unsupported file types", async () => {
    const { status, body } = await call(setup(), "POST", "/api/resumes", LONG_TEXT, "resume.docx");
    expect(status).toBe(400);
    expect(body.error).toMatch(/PDF or \.txt/);
  });
});
