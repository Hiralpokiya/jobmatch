import { readFileSync } from "node:fs";
import type { AppDeps } from "../src/server.js";
import type { Resume, ResumeStore } from "../src/resumes.js";
import type { User, UserStore } from "../src/auth.js";
import type { AiUsageStore } from "../src/aiLimit.js";

export const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

// A fake fetch: returns saved JSON for matching URLs, or an error status.
// This is "mocking": the code under test can't tell it isn't the real internet.
export function fakeFetch(routes: Record<string, unknown | number>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    for (const [fragment, body] of Object.entries(routes)) {
      if (url.includes(fragment)) {
        return typeof body === "number"
          ? new Response(null, { status: body })
          : new Response(JSON.stringify(body), { status: 200 });
      }
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
}

// In-memory stand-in for Postgres, with the same "only one active" rule.
export function memoryResumes(): ResumeStore {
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
      const r: Resume = { id: nextId++, name, filename, content, characters: content.length, isActive: !forJob && !rows.some((x) => x.isActive), forJob, updatedAt: now() };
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

// Counts AI uses in memory (same rules as the ai_usage table).
export function memoryAiUsage(): AiUsageStore {
  const counts = new Map<string, number>();
  return {
    async increment(userId, kind) {
      const key = `${userId}|${kind}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return counts.get(key)!;
    },
    async undo(userId, kind) {
      const key = `${userId}|${kind}`;
      counts.set(key, Math.max(0, (counts.get(key) ?? 0) - 1));
    },
  };
}

export const TEST_USER: User = { id: 1, email: "test@example.com", name: "Test", hasPassword: true, hasGoogle: false };

// A signed-in test user and in-memory stores, so API tests never touch the real database.
// Spread it and override what a test needs: createApp({ ...testDeps(), applications: () => store }).
export function testDeps(): AppDeps {
  const resumes = memoryResumes();
  return {
    currentUser: async () => TEST_USER,
    users: {} as UserStore,
    resumes: () => resumes,
    aiUsage: memoryAiUsage(),
    google: null,
  };
}
