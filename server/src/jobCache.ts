// Saves the last collection to disk (server/.cache/collected.json, never committed),
// so restarting the server doesn't mean downloading every job board again.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import type { Job } from "./models.js";

export interface Collected {
  jobs: Job[];
  errors: string[];
  companies: number;
  searches: number;
  at: number; // when it was collected (ms since 1970)
}

const DEFAULT_FILE = new URL("../.cache/collected.json", import.meta.url);

export async function saveCollected(data: Collected, file: URL = DEFAULT_FILE): Promise<void> {
  await mkdir(new URL("./", file), { recursive: true });
  await writeFile(file, JSON.stringify(data));
}

// Returns the saved collection if it's younger than maxAgeMs, otherwise null.
export async function loadCollected(maxAgeMs: number, file: URL = DEFAULT_FILE): Promise<Collected | null> {
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as Collected;
    if (!raw.at || Date.now() - raw.at > maxAgeMs) return null;
    // JSON turns Dates into strings; turn them back
    raw.jobs = raw.jobs.map((j) => ({ ...j, postedAt: j.postedAt ? new Date(j.postedAt as unknown as string) : null }));
    return raw;
  } catch {
    return null;
  }
}
