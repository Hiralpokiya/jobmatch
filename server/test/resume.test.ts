import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

const LONG_TEXT = "Software engineer with React, TypeScript, Node.js and PostgreSQL experience. ".repeat(5);

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "jobmatch-"));
  const file = pathToFileURL(join(dir, "resume.txt"));
  const unused = async () => { throw new Error("unused"); };
  return { file, app: createApp(unused, unused, file) };
}

async function call(app: ReturnType<typeof createApp>, method: string, path: string, body?: string, filename = "resume.txt") {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body ? { "Content-Type": "application/octet-stream", "X-Filename": filename } : {},
      body,
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe("resume upload", () => {
  it("reports no resume before upload, then saves a .txt upload", async () => {
    const { app, file } = setup();
    expect((await call(app, "GET", "/api/resume")).body.hasResume).toBe(false);

    const up = await call(app, "POST", "/api/resume", LONG_TEXT);
    expect(up.status).toBe(200);
    expect(up.body.characters).toBe(LONG_TEXT.trim().length);
    expect(readFileSync(file, "utf8")).toBe(LONG_TEXT.trim());

    const status = (await call(app, "GET", "/api/resume")).body;
    expect(status).toMatchObject({ hasResume: true, filename: "resume.txt" });
    expect(status.uploadedAt).toBeTruthy();
  });

  it("keeps the resume until it is removed", async () => {
    const { app } = setup();
    await call(app, "POST", "/api/resume", LONG_TEXT, "my_resume.txt");
    expect((await call(app, "GET", "/api/resume")).body.filename).toBe("my_resume.txt");
    expect((await call(app, "GET", "/api/resume")).body.hasResume).toBe(true); // still there on the next visit

    await call(app, "DELETE", "/api/resume");
    expect((await call(app, "GET", "/api/resume")).body.hasResume).toBe(false);
  });

  it("rejects files that are too short to be a resume", async () => {
    const { app } = setup();
    const { status, body } = await call(app, "POST", "/api/resume", "too short");
    expect(status).toBe(400);
    expect(body.error).toMatch(/scanned image/);
  });

  it("rejects unsupported file types", async () => {
    const { app } = setup();
    const { status, body } = await call(app, "POST", "/api/resume", LONG_TEXT, "resume.docx");
    expect(status).toBe(400);
    expect(body.error).toMatch(/PDF or \.txt/);
  });
});
