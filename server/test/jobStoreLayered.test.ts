import { describe, expect, it } from "vitest";
import { layeredJobStore, type JobStore } from "../src/jobStore.js";
import type { Collected } from "../src/jobCache.js";

const collection: Collected = { jobs: [], errors: [], companies: 1, searches: 0, at: 1 };
const store = (fail = false) => {
  const saved: Collected[] = [];
  const s: JobStore = { load: async () => null, save: async (c) => { if (fail) throw new Error("db down"); saved.push(c); } };
  return { s, saved };
};

describe("saving a collection", () => {
  it("writes the disk copy only when the database save fails", async () => {
    const db = store(), disk = store();
    await layeredJobStore(db.s, disk.s).save(collection);
    expect(db.saved).toHaveLength(1);
    expect(disk.saved).toHaveLength(0);              // no 100+ MB JSON string on every collection

    const down = store(true), disk2 = store();
    await layeredJobStore(down.s, disk2.s).save(collection);
    expect(disk2.saved).toHaveLength(1);              // database down: keep a copy on disk
  });

  it("passes the 'collection in progress' marker through", async () => {
    const calls: string[] = [];
    const db: JobStore = { load: async () => null, save: async () => {}, startAttempt: async () => { calls.push("start"); }, endAttempt: async () => { calls.push("end"); }, unfinishedAttempt: async () => new Date(5) };
    const s = layeredJobStore(db, store().s);
    await s.startAttempt!();
    await s.endAttempt!();
    expect(calls).toEqual(["start", "end"]);
    expect(await s.unfinishedAttempt!()).toEqual(new Date(5));
  });
});
