import { describe, expect, it } from "vitest";

describe("warmVectors with keys chosen by the caller", () => {
  it("saves each embedding under the given key", async () => {
    const { warmVectors, knownVectorsByKey } = await import("../src/embeddings.js");
    const saved: string[] = [];
    const store = { get: async () => new Map<string, number[]>(), put: async (rows: [string, number[]][]) => { saved.push(...rows.map(([h]) => h)); } };
    const fetchFn = (async (_u: string, init?: RequestInit) => {
      const { input } = JSON.parse(String(init!.body));
      return new Response(JSON.stringify({ data: input.map((_: string, index: number) => ({ index, embedding: [index + 1, 0] })) }));
    }) as unknown as typeof fetch;
    await warmVectors("k", [["original-key-1", "cleaned text one"], ["original-key-2", "cleaned text two"]], store, fetchFn);
    expect(saved).toEqual(["original-key-1", "original-key-2"]);
    const [a, b, none] = await knownVectorsByKey(["original-key-1", "original-key-2", "nope"], store);
    expect(Array.from(a!)).toEqual([1, 0]);
    expect(Array.from(b!)).toEqual([2, 0]);
    expect(none).toBeNull();
  });
});
