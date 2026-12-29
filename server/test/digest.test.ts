import { describe, expect, it } from "vitest";
import { isDue, localHour, pickNew, renderDigest, isTimeZone, type DigestStore, type DigestUser } from "../src/digest.js";
import { createApp, type Loader } from "../src/server.js";
import { buildMatches, type Match } from "../src/matches.js";
import type { Job } from "../src/models.js";
import { testDeps, TEST_USER } from "./helpers.js";

const NOW = new Date("2026-12-29T16:05:00Z"); // 8:05 in Los Angeles
const H = 3_600_000;

describe("when the daily email goes out", () => {
  it("knows the hour in your time zone", () => {
    expect(localHour(NOW, "America/Los_Angeles")).toBe(8);
    expect(localHour(NOW, "Asia/Kolkata")).toBe(21);
    expect(isTimeZone("America/New_York")).toBe(true);
    expect(isTimeZone("Mars/Base")).toBe(false);
  });
  it("is due at your hour, once a day", () => {
    const u = { hour: 8, timeZone: "America/Los_Angeles" };
    expect(isDue({ ...u, sentAt: null }, NOW)).toBe(true);
    expect(isDue({ ...u, sentAt: new Date(NOW.getTime() - 10 * 60_000) }, NOW)).toBe(false); // sent 10 min ago
    expect(isDue({ ...u, sentAt: new Date(NOW.getTime() - 24 * H) }, NOW)).toBe(true);
    expect(isDue({ ...u, hour: 9, sentAt: null }, NOW)).toBe(false);
  });
});

const m = (id: string, hoursAgo: number, fit?: Match["fit"], score = 0.5) =>
  ({ id, title: `Engineer ${id}`, company: "Acme", location: "Austin, TX", url: `https://x/${id}`, postedAt: new Date(NOW.getTime() - hoursAgo * H).toISOString(), fit, score }) as unknown as Match;

describe("which jobs are in it", () => {
  it("new strong and good matches, strong first, best score first", () => {
    const picked = pickNew([m("old", 30, "strong"), m("good1", 2, "good", 0.9), m("possible", 2, "possible"), m("strong1", 5, "strong", 0.6), m("strong2", 1, "strong", 0.8)], new Date(NOW.getTime() - 24 * H));
    expect(picked.map((x) => x.id)).toEqual(["strong2", "strong1", "good1"]);
  });
  it("keeps the email safe to open: job text can't inject HTML", () => {
    const evil = { ...m("x", 1, "strong"), title: `<img src=x onerror=alert(1)>`, company: `"Acme" & Co` } as Match;
    const { html, subject, text } = renderDigest({ name: "Hiral Pokiya", jobs: [evil], more: 0, appUrl: "https://app" });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&quot;Acme&quot; &amp; Co");
    expect(html).toContain("Hi Hiral,");
    expect(html).toContain('href="https://app/jobs/x"');
    expect(subject).toMatch(/^1 new job match:/);
    expect(text).toContain("https://app/jobs/x");
  });
});

// ---- through the API ----
const job = (n: string, hoursAgo: number): Job => ({
  source: "greenhouse", externalId: n, company: "Acme", title: `Junior Software Engineer ${n}`, location: "Austin, TX",
  remote: false, url: `https://boards.greenhouse.io/acme/jobs/${n}`, description: "", postedAt: new Date(Date.now() - hoursAgo * H),
});
function memoryDigest(): DigestStore & { rows: Map<number, DigestUser & { enabled: boolean }> } {
  const rows = new Map<number, DigestUser & { enabled: boolean }>();
  return {
    rows,
    async get(id) { const r = rows.get(id); return { enabled: !!r?.enabled, hour: r?.hour ?? 8, timeZone: r?.timeZone ?? "America/Los_Angeles", sentAt: r?.sentAt?.toISOString() ?? null }; },
    async save(id, s) { const r = rows.get(id); rows.set(id, { id, email: TEST_USER.email, name: TEST_USER.name, filters: null, sentAt: r?.sentAt ?? null, ...s }); },
    async enabledUsers() { return [...rows.values()].filter((r) => r.enabled); },
    async markSent(id, at) { rows.get(id)!.sentAt = at; },
  };
}
async function call(app: ReturnType<typeof createApp>, method: string, path: string, body?: unknown) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}
function setup(opts: { email?: boolean; jobs?: Job[]; applied?: string[] } = {}) {
  const sent: { to: string; subject: string; html: string }[] = [];
  const digest = memoryDigest();
  const jobs = opts.jobs ?? [job("A", 2), job("B", 30)];
  const app = createApp({
    ...testDeps(),
    load: (async (o) => buildMatches(jobs, 1, [], o)) as Loader,
    digest,
    sendEmail: opts.email === false ? null : async (msg) => { sent.push(msg); },
    appUrl: "https://jobmatch.test",
    settings: () => ({ get: async () => ({ filters: null, sort: null }), save: async () => {}, setOnboarded: async () => {} }),
    applications: () => ({ list: async () => (opts.applied ?? []).map((id) => ({ status: "applied", source: "greenhouse", externalId: id, url: "https://elsewhere" })) as never, create: async () => { throw new Error("x"); }, updateStatus: async () => null, attachResume: async () => null }),
  });
  return { app, sent, digest };
}

describe("daily email API", () => {
  it("says when email isn't set up", async () => {
    const { app } = setup({ email: false });
    expect((await call(app, "GET", "/api/digest")).body).toMatchObject({ enabled: false, available: false });
    expect((await call(app, "POST", "/api/digest/test")).status).toBe(503);
  });

  it("checks what you save", async () => {
    const { app } = setup();
    expect((await call(app, "PUT", "/api/digest", { enabled: true, hour: 25, timeZone: "America/Los_Angeles" })).status).toBe(400);
    expect((await call(app, "PUT", "/api/digest", { enabled: true, hour: 8, timeZone: "Nowhere/Land" })).status).toBe(400);
    expect((await call(app, "PUT", "/api/digest", { enabled: "yes", hour: 8, timeZone: "America/Los_Angeles" })).status).toBe(400);
    const ok = await call(app, "PUT", "/api/digest", { enabled: true, hour: 7, timeZone: "America/New_York" });
    expect(ok.body).toMatchObject({ enabled: true, hour: 7, timeZone: "America/New_York", available: true });
  });

  it("sends a test email with the last day's new jobs, at most 5 a day", async () => {
    const { app, sent } = setup();
    const r = await call(app, "POST", "/api/digest/test");
    expect(r.body).toMatchObject({ ok: true, to: TEST_USER.email });
    expect(sent[0].html).toContain("Junior Software Engineer A");
    expect(sent[0].html).not.toContain("Junior Software Engineer B"); // 30 hours old
    for (let i = 0; i < 4; i++) await call(app, "POST", "/api/digest/test");
    expect((await call(app, "POST", "/api/digest/test")).status).toBe(429);
  });

  it("the scheduled round: sends at your hour, once, without jobs you applied to", async () => {
    const { app, sent, digest } = setup({ jobs: [job("A", 2), job("C", 3)], applied: ["C"] });
    const hourNow = new Date().getUTCHours();
    await call(app, "PUT", "/api/digest", { enabled: true, hour: hourNow, timeZone: "UTC" });
    const round = app.locals.sendDigests as (now?: Date) => Promise<{ sent: number; skipped: number }>;
    expect(await round()).toEqual({ sent: 1, skipped: 0 });
    expect(sent[0].html).toContain("Engineer A");
    expect(sent[0].html).not.toContain("Engineer C");
    expect(await round()).toEqual({ sent: 0, skipped: 0 }); // already sent today
    digest.rows.get(TEST_USER.id)!.hour = (hourNow + 1) % 24;
    digest.rows.get(TEST_USER.id)!.sentAt = null;
    expect(await round()).toEqual({ sent: 0, skipped: 0 }); // not your hour
  });

  it("no email when nothing is new", async () => {
    const { app, sent } = setup({ jobs: [job("B", 30)] });
    await call(app, "PUT", "/api/digest", { enabled: true, hour: new Date().getUTCHours(), timeZone: "UTC" });
    expect(await (app.locals.sendDigests as () => Promise<unknown>)()).toEqual({ sent: 0, skipped: 1 });
    expect(sent).toHaveLength(0);
  });
});
