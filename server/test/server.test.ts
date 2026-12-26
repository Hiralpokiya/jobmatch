import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import { buildMatches } from "../src/matches.js";
import type { Job } from "../src/models.js";

const job = (title: string, description = ""): Job => ({
  source: "greenhouse", externalId: title, company: "Acme", title, location: "Irvine, CA",
  remote: false, url: "https://x", description, postedAt: null,
});

async function get(app: ReturnType<typeof createApp>, path: string) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe("API", () => {
  it("GET /health", async () => {
    expect((await get(createApp(), "/health")).body).toEqual({ ok: true });
  });

  it("GET /api/matches returns funnel and matches, and caches", async () => {
    let calls = 0;
    const app = createApp(async () => {
      calls++;
      return buildMatches([job("Software Engineer I"), job("Senior Engineer"), job("Account Executive")], 1);
    });
    const { status, body } = await get(app, "/api/matches");
    expect(status).toBe(200);
    expect(body.funnel).toEqual({ collected: 3, passedLevelAndVisa: 2, eligible: 1 });
    expect(body.matches[0]).toMatchObject({ title: "Software Engineer I", reasons: ["early-career title"] });
    await get(app, "/api/matches");
    expect(calls).toBe(1); // second request served from cache
  });

  it("returns 500 with a message when loading fails", async () => {
    const app = createApp(async () => { throw new Error("boom"); });
    const { status, body } = await get(app, "/api/matches");
    expect(status).toBe(500);
    expect(body.error).toBe("boom");
  });
});
