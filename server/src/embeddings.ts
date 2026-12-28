// Turns text into an embedding (a list of 1536 numbers that captures meaning)
// using OpenAI's embeddings API. Results are cached by text hash, so the same text is never paid for twice:
//   in memory (fastest) -> in Postgres (survives restarts) -> OpenAI (only for texts never seen before).
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type pg from "pg";

export type Vector = ArrayLike<number>;
export type EmbedFn = (texts: string[]) => Promise<Vector[]>;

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
// Float32Array: 4 bytes per number instead of 8+, so 6,500 jobs x 1,536 numbers fit in ~40 MB.
const memory = new Map<string, Float32Array>();

// One OpenAI request, retried when OpenAI says "slow down" (HTTP 429), as it will while scoring thousands of jobs.
async function requestEmbeddings(apiKey: string, input: string[], fetchFn: typeof fetch): Promise<number[][]> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetchFn("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ model: MODEL, input }),
    });
    if (res.status === 429 && attempt < 6) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 5000 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, Math.min(wait, 60_000)));
      continue;
    }
    if (!res.ok) throw new Error(`OpenAI embeddings: HTTP ${res.status}`);
    const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
    const out: number[][] = new Array(input.length);
    for (const item of body.data) out[item.index] = item.embedding;
    return out;
  }
}

// Loads what the long-term store has for these hashes into memory.
async function fromStore(store: EmbedCache, hashes: string[]) {
  const notInMemory = [...new Set(hashes.filter((h) => !memory.has(h)))];
  for (let i = 0; i < notInMemory.length; i += 250) {
    const stored = await store.get(notInMemory.slice(i, i + 250)).catch(() => new Map<string, number[]>());
    for (const [h, v] of stored) memory.set(h, Float32Array.from(v));
  }
}

// The key an embedding is stored under for this text (same clipping as everywhere else).
export const embedKey = (text: string) => textHash(text.slice(0, MAX_CHARS));

// Like knownVectors, when the caller already has the keys (no need to keep the texts around).
export async function knownVectorsByKey(keys: string[], store: EmbedCache): Promise<(Float32Array | null)[]> {
  await fromStore(store, keys);
  return keys.map((h) => memory.get(h) ?? null);
}

// Embeddings already known (memory or database) — never calls OpenAI, so it's always fast.
// Texts not scored yet come back as null.
export async function knownVectors(texts: string[], store: EmbedCache): Promise<(Float32Array | null)[]> {
  const hashes = texts.map((t) => textHash(t.slice(0, MAX_CHARS)));
  await fromStore(store, hashes);
  return hashes.map((h) => memory.get(h) ?? null);
}

// Scores texts that have no embedding yet, in the background, 100 at a time (one run at a time).
let warming: Promise<void> | null = null;
// Takes texts, or [key, text] pairs to save each result under a key of the caller's choosing
// (the server keys jobs by their original text, then sends the shorter cleaned-up text).
export function warmVectors(apiKey: string, texts: string[] | [string, string][], store: EmbedCache, fetchFn: typeof fetch = fetch): Promise<void> {
  if (warming) return warming;
  warming = (async () => {
    const pairs = texts.map((t): [string, string] => (typeof t === "string" ? [embedKey(t), t.slice(0, MAX_CHARS)] : [t[0], t[1].slice(0, MAX_CHARS)]));
    const clipped = [...new Map(pairs).entries()];
    await fromStore(store, clipped.map(([h]) => h));
    const missing = clipped.filter(([h]) => !memory.has(h));
    if (!missing.length) return;
    const started = Date.now();
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      const vectors = await requestEmbeddings(apiKey, batch.map(([, t]) => t), fetchFn);
      const fresh: [string, number[]][] = batch.map(([h], k) => [h, vectors[k]]);
      for (const [h, v] of fresh) memory.set(h, Float32Array.from(v));
      await store.put(fresh).catch((err) => console.warn(`Couldn't save embeddings: ${(err as Error).message}`));
    }
    console.log(`Scored ${missing.length} jobs in the background in ${((Date.now() - started) / 1000).toFixed(0)}s`);
  })().finally(() => { warming = null; });
  return warming;
}

export function openAIEmbed(apiKey: string, fetchFn: typeof fetch = fetch, store: EmbedCache = fileEmbedCache()): EmbedFn {
  return async (texts) => {
    const clipped = texts.map((t) => t.slice(0, MAX_CHARS));
    const hashes = clipped.map(textHash);
    await fromStore(store, hashes); // 1. memory, 2. long-term store
    // 3. OpenAI, only for texts never embedded before
    const missing = [...new Map(clipped.map((t, i) => [hashes[i], t])).entries()].filter(([h]) => !memory.has(h));
    for (let i = 0; i < missing.length; i += BATCH) {
      const batch = missing.slice(i, i + BATCH);
      const vectors = await requestEmbeddings(apiKey, batch.map(([, t]) => t), fetchFn);
      const fresh: [string, number[]][] = batch.map(([h], k) => [h, vectors[k]]);
      for (const [h, v] of fresh) memory.set(h, Float32Array.from(v));
      await store.put(fresh).catch((err) => console.warn(`Couldn't save embeddings: ${(err as Error).message}`));
    }
    return hashes.map((h) => memory.get(h)!);
  };
}
