// Turns text into an embedding (a list of 1536 numbers that captures meaning)
// using OpenAI's embeddings API. Results are cached by text hash, so the same text is never paid for twice:
//   in memory (fastest) -> in Postgres (survives restarts) -> OpenAI (only for texts never seen before).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type pg from "pg";

export type EmbedFn = (texts: string[]) => Promise<number[][]>;

const MODEL = "text-embedding-3-small";
const MAX_CHARS = 8000; // keep each text well under the model's input limit
const BATCH = 100;      // texts per request, well under OpenAI's per-request limit

export const textHash = (text: string) => createHash("sha256").update(`${MODEL}:${text}`).digest("hex");

// Long-term storage for embeddings.
export interface EmbedCache {
  get(hashes: string[]): Promise<Map<string, number[]>>;
  put(entries: [string, number[]][]): Promise<void>;
}

export function pgEmbedCache(pool: pg.Pool): EmbedCache {
  return {
    async get(hashes) {
      if (!hashes.length) return new Map();
      const { rows } = await pool.query("SELECT text_hash, embedding FROM embedding_cache WHERE text_hash = ANY($1)", [hashes]);
      return new Map(rows.map((r) => [r.text_hash, (r.embedding as (number | string)[]).map(Number)]));
    },
    async put(entries) {
      if (!entries.length) return;
      // One INSERT for the whole batch: the vectors travel as JSON and become REAL[] in Postgres.
      await pool.query(
        `INSERT INTO embedding_cache (text_hash, embedding)
         SELECT x.h, ARRAY(SELECT jsonb_array_elements_text(x.v)::real)
           FROM jsonb_to_recordset($1::jsonb) AS x(h text, v jsonb)
         ON CONFLICT (text_hash) DO NOTHING`,
        [JSON.stringify(entries.map(([h, v]) => ({ h, v })))],
      );
    },
  };
}

// The old disk cache (server/.cache/embeddings.json), still used by scripts that run without a database.
export function fileEmbedCache(file = new URL("../.cache/embeddings.json", import.meta.url)): EmbedCache {
  let all: Record<string, number[]> | null = null;
  const load = async () => (all ??= JSON.parse(await readFile(file, "utf8").catch(() => "{}")) as Record<string, number[]>);
  return {
    async get(hashes) {
      const data = await load();
      return new Map(hashes.filter((h) => data[h]).map((h) => [h, data[h]]));
    },
    async put(entries) {
      const data = await load();
      for (const [h, v] of entries) data[h] = v;
      await mkdir(new URL("./", file), { recursive: true });
      await writeFile(file, JSON.stringify(data));
    },
  };
}

// In-memory layer shared by every request (the server keeps it until it restarts).
const memory = new Map<string, number[]>();

export function openAIEmbed(apiKey: string, fetchFn: typeof fetch = fetch, store: EmbedCache = fileEmbedCache()): EmbedFn {
  return async (texts) => {
    const clipped = texts.map((t) => t.slice(0, MAX_CHARS));
    const hashes = clipped.map(textHash);

    // 1. memory, 2. long-term store
    const notInMemory = [...new Set(hashes.filter((h) => !memory.has(h)))];
    if (notInMemory.length) {
      const stored = await store.get(notInMemory).catch(() => new Map<string, number[]>());
      for (const [h, v] of stored) memory.set(h, v);
    }

    // 3. OpenAI, only for texts never embedded before
    const missing = [...new Map(clipped.map((t, i) => [hashes[i], t])).entries()].filter(([h]) => !memory.has(h));
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      const res = await fetchFn("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: MODEL, input: batch.map(([, t]) => t) }),
      });
      if (!res.ok) throw new Error(`OpenAI embeddings: HTTP ${res.status}`);
      const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
      const fresh: [string, number[]][] = body.data.map((item) => [batch[item.index][0], item.embedding]);
      for (const [h, v] of fresh) memory.set(h, v);
      await store.put(fresh).catch((err) => console.warn(`Couldn't save embeddings: ${(err as Error).message}`));
    }
    return hashes.map((h) => memory.get(h)!);
  };
}
