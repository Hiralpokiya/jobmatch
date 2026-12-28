import { describe, expect, it } from "vitest";
import { scorePastedJob } from "../src/score.js";
import { createApp } from "../src/server.js";
import { testDeps } from "./helpers.js";

const fakeEmbed = async (texts: string[]) => texts.map((t) => (t.includes("React") ? [1, 0] : [0, 1]));

describe("scorePastedJob", () => {
  it("runs the filters and scores against the resume", async () => {
    const r = await scorePastedJob(
      { title: "Software Engineer I", description: "React and Node.js. 1+ years.", location: "Irvine, CA" },
      "React resume",
      fakeEmbed,
    );
    expect(r.eligible).toBe(true);
    expect(r.reasons).toContain("early-career title");
    expect(r.score).toBeCloseTo(1);
  });

  it("explains why a job is blocked", async () => {
    const r = await scorePastedJob(
      { title: "Senior Software Engineer", description: "Must be a U.S. citizen. 6+ years." },
      "resume",
      null,
    );
    expect(r.eligible).toBe(false);
    expect(r.reasons).toEqual(expect.arrayContaining(["requires US citizenship", "asks for 6+ years"]));
    expect(r.score).toBeNull();
  });
});

describe("POST /api/score", () => {
  async function post(body: unknown) {
    const app = createApp({ ...testDeps(), load: async () => { throw new Error("unused"); }, score: async (job) => ({
      eligible: true, reasons: [job.title], minYears: null, level: "entry", countries: ["United States"], workType: "onsite", role: "Software Engineering", failed: [], score: 0.5,
    }) });
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/score`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      return { status: res.status, body: await res.json() };
    } finally {
      server.close();
    }
  }

  it("scores a valid job", async () => {
    const { status, body } = await post({ title: "Software Engineer", description: "React" });
    expect(status).toBe(200);
    expect(body.score).toBe(0.5);
  });

  it("rejects a missing description with 400", async () => {
    const { status, body } = await post({ title: "Software Engineer" });
    expect(status).toBe(400);
    expect(body.error).toMatch(/required/);
  });
});
