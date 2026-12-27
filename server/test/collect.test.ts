import { describe, expect, it } from "vitest";
import { collect } from "../src/collect.js";
import { fakeFetch, fixture } from "./helpers.js";

describe("collect", () => {
  it("keeps going when one company fails", async () => {
    const { jobs, errors } = await collect(
      [
        { name: "Good Co", ats: "greenhouse", board: "good" },
        { name: "Broken Co", ats: "greenhouse", board: "broken" },
      ],
      fakeFetch({ "boards/good/": fixture("greenhouse.json"), "boards/broken/": 500 }),
    );
    expect(jobs).toHaveLength(2);
    expect(errors).toEqual(["Broken Co: Greenhouse broken: HTTP 500"]);
  });
});

import { mapLimit } from "../src/limit.js";
import { loadCollected, saveCollected } from "../src/jobCache.js";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

describe("speed-ups", () => {
  it("mapLimit runs tasks side by side (never more than the limit) and keeps the order", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimit([30, 10, 20, 5, 15], 2, async (ms, i) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, ms));
      running--;
      return i;
    });
    expect(out).toEqual([0, 1, 2, 3, 4]);
    expect(peak).toBe(2);
  });

  it("collect reports how long each board took", async () => {
    const { timings } = await collect([{ name: "Good Co", ats: "greenhouse", board: "good" }], fakeFetch({ "boards/good/": fixture("greenhouse.json") }));
    expect(timings[0]).toMatchObject({ name: "Good Co", jobs: 2 });
  });

  it("saves a collection to disk and reads it back (with real Dates) while it's fresh", async () => {
    const file = pathToFileURL(join(await mkdtemp(join(tmpdir(), "jobmatch-")), "collected.json"));
    const job = { source: "greenhouse" as const, externalId: "1", company: "A", title: "SWE", location: "", remote: false, url: "u", description: "", postedAt: new Date("2026-12-01") };
    await saveCollected({ jobs: [job], errors: [], companies: 1, searches: 0, at: Date.now() }, file);
    const back = await loadCollected(60_000, file);
    expect(back?.jobs[0].postedAt).toBeInstanceOf(Date);
    expect(await loadCollected(-1, file)).toBeNull(); // too old
  });
});
