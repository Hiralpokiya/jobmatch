// Turns text into an embedding (a list of 1536 numbers that captures meaning)
// using OpenAI's embeddings API. Results are cached on disk by text hash,
// so the same job is never paid for twice.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";

export type EmbedFn = (texts: string[]) => Promise<number[][]>;

const MODEL = "text-embedding-3-small";
const CACHE_FILE = new URL("../.cache/embeddings.json", import.meta.url);
const MAX_CHARS = 8000; // keep each text well under the model's input limit

const hash = (text: string) => createHash("sha256").update(`${MODEL}:${text}`).digest("hex");

// Read the (large) cache file once, then keep it in memory for the life of the server.
let memory: Record<string, number[]> | null = null;
async function loadCache(): Promise<Record<string, number[]>> {
  if (memory) return memory;
  try {
    memory = JSON.parse(await readFile(CACHE_FILE, "utf8")) as Record<string, number[]>;
  } catch {
    memory = {};
  }
  return memory;
}

const BATCH = 100; // texts per request, well under OpenAI's per-request limit

export function openAIEmbed(apiKey: string, fetchFn: typeof fetch = fetch): EmbedFn {
  return async (texts) => {
    const cache = await loadCache();
    const clipped = texts.map((t) => t.slice(0, MAX_CHARS));
    const missing = [...new Set(clipped.filter((t) => !cache[hash(t)]))];

    if (missing.length > 0) {
      for (let i = 0; i < missing.length; i += BATCH) {
        const batch = missing.slice(i, i + BATCH);
        const res = await fetchFn("https://api.openai.com/v1/embeddings", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model: MODEL, input: batch }),
        });
        if (!res.ok) throw new Error(`OpenAI embeddings: HTTP ${res.status}`);
        const body = (await res.json()) as { data: { embedding: number[]; index: number }[] };
        for (const item of body.data) cache[hash(batch[item.index])] = item.embedding;
      }
      await mkdir(new URL("../.cache/", import.meta.url), { recursive: true });
      await writeFile(CACHE_FILE, JSON.stringify(cache));
    }
    return clipped.map((t) => cache[hash(t)]);
  };
}
