import { describe, expect, it } from "vitest";
import { openAIEmbed, textHash, type EmbedCache } from "../src/embeddings.js";
import { layeredJobStore, type JobStore } from "../src/jobStore.js";
import type { Collected } from "../src/jobCache.js";

function memoryCache(): EmbedCache & { data: Map<string, number[]>; gets: number } {
  const data = new Map<string, number[]>();
  return {
    data, gets: 0,
    async get(h) { this.gets++; return new Map(h.filter((x) => data.has(x)).map((x) => [x, data.get(x)!])); },
    async put(e) { for (const [h, v] of e) data.set(h, v); },
  };
}

function fakeOpenAI() {
  const sent: string[] = [];
  const fn = (async (_url: string, init?: RequestInit) => {
    const { input } = JSON.parse(String(init!.body)) as { input: string[] };
    sent.push(...input);
    return new Response(JSON.stringify({ data: input.map((t, index) => ({ index, embedding: [t.length, 1] })) }));
  }) as unknown as typeof fetch;
  return { fn, sent };
}

describe("embedding cache", () => {
  it("asks OpenAI only for texts it has never seen, and saves them for after a restart", async () => {
    const store = memoryCache();
    const ai = fakeOpenAI();
    const embed = openAIEmbed("key", ai.fn, store);
    const first = (await embed(["job one text", "job two text!", "job one text"])).map((v) => Array.from(v));
    expect(first).toEqual([[12, 1], [13, 1], [12, 1]]);
    expect(ai.sent).toEqual(["job one text", "job two text!"]);          // duplicates sent once
    expect(store.data.has(textHash("job one text"))).toBe(true);         // saved to the database

    await embed(["job one text", "job three"]);
    expect(ai.sent).toEqual(["job one text", "job two text!", "job three"]); // only the new one
  });

  it("uses saved embeddings instead of paying again (e.g. after the server restarts)", async () => {
    const store = memoryCache();
    store.data.set(textHash("saved before restart"), [9, 9]);
    const ai = fakeOpenAI();
    expect((await openAIEmbed("key", ai.fn, store)(["saved before restart"])).map((v) => Array.from(v))).toEqual([[9, 9]]);
    expect(ai.sent).toEqual([]);
  });

  it("still works when the database is down", async () => {
    const broken: EmbedCache = { get: async () => { throw new Error("db down"); }, put: async () => { throw new Error("db down"); } };
    const ai = fakeOpenAI();
    expect((await openAIEmbed("key", ai.fn, broken)(["db is down text"])).map((v) => Array.from(v))).toEqual([[15, 1]]);
  });
});

describe("job store", () => {
  const sample: Collected = { jobs: [], errors: [], companies: 37, searches: 5, at: Date.now() };

  it("reads from the database first, and falls back to the disk copy if the database fails", async () => {
    const db: JobStore = { load: async () => { throw new Error("db down"); }, save: async () => {} };
    const disk: JobStore = { load: async () => sample, save: async () => {} };
    expect(await layeredJobStore(db, disk).load()).toBe(sample);
  });

  it("saves to both, and a database failure doesn't lose the collection", async () => {
    let onDisk: Collected | null = null;
    const db: JobStore = { load: async () => null, save: async () => { throw new Error("db down"); } };
    const disk: JobStore = { load: async () => onDisk, save: async (c) => { onDisk = c; } };
    await layeredJobStore(db, disk).save(sample);
    expect(onDisk).toBe(sample);
  });
});
