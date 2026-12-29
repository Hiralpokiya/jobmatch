import { describe, expect, it } from "vitest";
import { createApp, type Loader } from "../src/server.js";
import { testDeps } from "./helpers.js";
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
    expect((await get(createApp(testDeps()), "/health")).body).toEqual({ ok: true });
  });

  it("GET /api/matches returns funnel and matches, and caches", async () => {
    let calls = 0;
    const app = createApp({ ...testDeps(), load: async () => {
      calls++;
      return buildMatches([job("Software Engineer I"), job("Senior Engineer"), job("Account Executive")], 1);
    } });
    const { status, body } = await get(app, "/api/matches");
    expect(status).toBe(200);
    expect(body.funnel).toEqual({ collected: 3, passedLevelAndVisa: 2, eligible: 1 });
    expect(body.matches[0]).toMatchObject({ title: "Software Engineer I", reasons: ["early-career title"] });
    await get(app, "/api/matches");
    expect(calls).toBe(1); // second request served from cache
  });

  it("returns 500 with a message when loading fails", async () => {
    const app = createApp({ ...testDeps(), load: async () => { throw new Error("boom"); } });
    const { status, body } = await get(app, "/api/matches");
    expect(status).toBe(500);
    expect(body.error).toBe("boom");
  });
});

describe("GET /api/jobs", () => {
  const jobs = [job("Software Engineer, New Grad"), job("Senior Software Engineer"), job("Account Executive")];
  const app = () => createApp({ ...testDeps(), load: async () => buildMatches(jobs, 1) });

  it("lists every job with its stage, and keeps allJobs out of /api/matches", async () => {
    const res = await get(app(), "/api/jobs?stage=all");
    expect(res.body.total).toBe(3);
    expect(res.body.counts).toEqual({ blocked: 1, filtered: 1, shortlisted: 1 });
    expect((await get(app(), "/api/matches")).body.allJobs).toBeUndefined();
  });

  it("stage=passed hides jobs blocked by level/visa rules; q searches", async () => {
    expect((await get(app(), "/api/jobs?stage=passed")).body.total).toBe(2);
    expect((await get(app(), "/api/jobs?stage=all&q=account")).body.total).toBe(1);
  });
});

describe("filter pills on the API", () => {
  it("rebuilds with the rules in the URL; 'no sponsorship needed' shows no-sponsor jobs", async () => {
    const jobs = [job("Software Engineer I"), job("Senior Software Engineer"), job("Software Engineer", "We do not sponsor visas.")];
    const app = createApp({ ...testDeps(), load: (async (opts) => buildMatches(jobs, 1, [], opts)) as Loader });
    expect((await get(app, "/api/matches")).body.funnel.eligible).toBe(1);
    const res = await get(app, "/api/matches?levels=entry,experienced");
    expect(res.body.funnel.eligible).toBe(2);           // senior back, no-sponsorship job still out
    const all = await get(app, "/api/matches?levels=entry,experienced&off=clearance,sponsorship");
    expect(all.body.funnel.eligible).toBe(3);           // "No sponsorship needed": every job
    expect(all.body.filters).toMatchObject({ off: ["clearance", "sponsorship"] });
  });
});

describe("GET /api/jobs-by-url", () => {
  it("finds a job from its apply-page address, and says when it's unknown", async () => {
    const posting = { ...job("Software Engineer I"), source: "lever" as const, externalId: "abc", url: "https://jobs.lever.co/acme/abc" };
    const app = createApp({
      ...testDeps(),
      load: async () => buildMatches([posting], 1),
      lookupUrl: async (u) => (u.includes("/acme/abc") ? posting : null),
    });
    await get(app, "/api/matches"); // fills the cache so the match label is known
    const found = await get(app, `/api/jobs-by-url?url=${encodeURIComponent("https://jobs.lever.co/acme/abc/apply")}`);
    expect(found.body).toMatchObject({ found: true, onList: true, job: { id: "lever:abc", company: "Acme" } });
    const unknown = await get(app, `/api/jobs-by-url?url=${encodeURIComponent("https://jobs.lever.co/other/xyz")}`);
    expect(unknown.body).toEqual({ found: false, board: "other" });
  });
});

describe("GET /api/matches pages", () => {
  // "Entry" titles, so the default filters keep all 25
  const many = Array.from({ length: 25 }, (_, i) => job(`Junior Software Engineer ${String.fromCharCode(65 + i)}`));
  const app = () => createApp({ ...testDeps(), load: (async (o) => buildMatches(many, 1, [], o)) as Loader });

  it("returns one page of 10 with the total", async () => {
    const p1 = (await get(app(), "/api/matches?pageSize=10&page=1")).body;
    expect(p1).toMatchObject({ total: 25, page: 1, pageSize: 10 });
    expect(p1.matches).toHaveLength(10);
    const p3 = (await get(app(), "/api/matches?pageSize=10&page=3")).body;
    expect(p3.matches).toHaveLength(5);
    expect(new Set([...p1.matches, ...p3.matches].map((m: { id: string }) => m.id)).size).toBe(15); // no overlap
  });

  it("clamps silly page numbers", async () => {
    expect((await get(app(), "/api/matches?pageSize=10&page=99")).body.page).toBe(3);
    expect((await get(app(), "/api/matches?pageSize=10&page=-4")).body.page).toBe(1);
  });
});

describe("saved filters", () => {
  it("keeps your filters and sort order, and stores only known values", async () => {
    let saved: unknown = { filters: null, sort: null };
    const settings = { get: async () => saved as never, save: async (s: unknown) => { saved = s; }, setOnboarded: async () => {} };
    const app = createApp({ ...testDeps(), settings: () => settings });
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    const call = (method: string, body?: unknown) => fetch(`http://127.0.0.1:${port}/api/settings`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }).then((r) => r.json());
    try {
      expect(await call("GET")).toEqual({ filters: null, sort: null });
      const put = await call("PUT", { sort: "newest", filters: { levels: ["entry", "wizard"], countries: ["United States"], workTypes: ["remote"], roles: [], off: ["location", "nonsense"], postedWithinHours: 168, roleMode: "show" } });
      expect(put.sort).toBe("newest");
      expect(put.filters).toMatchObject({ levels: ["entry"], countries: ["United States"], workTypes: ["remote"], postedWithinHours: 168, off: ["location"] });
      expect(await call("GET")).toEqual(put);
    } finally {
      server.close();
    }
  });
});

describe("jobs you applied to leave the Jobs list", () => {
  const jobs = ["A", "B", "C", "D", "E"].map((l) => ({ ...job(`Junior Software Engineer ${l}`), url: `https://jobs.lever.co/acme/${l}` }));
  const app = (apps: { status: string; source: string | null; externalId: string | null; url: string }[]) =>
    createApp({
      ...testDeps(),
      load: (async (o) => buildMatches(jobs, 1, [], o)) as Loader,
      applications: () => ({ list: async () => apps as never, create: async () => { throw new Error("x"); }, updateStatus: async () => null, attachResume: async () => null }),
    });
  const titles = (body: { matches: { title: string }[] }) => body.matches.map((m) => m.title.slice(-1)).sort().join("");

  it("hides applied (and later stages), keeps saved and referral-asked", async () => {
    const body = (await get(app([
      { status: "applied", source: "greenhouse", externalId: "Junior Software Engineer A", url: "https://elsewhere" },
      { status: "interview", source: "greenhouse", externalId: "Junior Software Engineer B", url: "https://elsewhere" },
      { status: "saved", source: "greenhouse", externalId: "Junior Software Engineer C", url: "https://elsewhere" },
      { status: "referral_asked", source: "greenhouse", externalId: "Junior Software Engineer D", url: "https://elsewhere" },
    ]), "/api/matches?pageSize=10")).body;
    expect(titles(body)).toBe("CDE");
    expect(body).toMatchObject({ total: 3, hiddenApplied: 2 });
  });

  it("also matches by link (applications added by hand, or from the extension)", async () => {
    const body = (await get(app([
      { status: "applied", source: "manual", externalId: null, url: "https://jobs.lever.co/acme/E/apply?lever-source=x" },
    ]), "/api/matches?pageSize=10")).body;
    expect(titles(body)).toBe("ABCD");
    expect(body.hiddenApplied).toBe(1);
  });
});
