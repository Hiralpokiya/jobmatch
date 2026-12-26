import { describe, expect, it } from "vitest";
import { rankMatches } from "../src/rank.js";
import type { Match } from "../src/matches.js";

const match = (id: string): Match => ({
  id, company: "Acme", title: id, location: "", locations: [], postings: [], remote: false, url: "", postedAt: null, reasons: [],
  level: "entry", workType: "onsite", minYears: null, role: "Software Engineering",
});

// A fake embedder: no internet, no API key. Each text gets a fixed vector.
const VECTORS: Record<string, number[]> = {
  resume: [1, 0],
  "react job": [0.9, 0.1],   // close to the resume
  "firmware job": [0, 1],    // unrelated
};
const fakeEmbed = async (texts: string[]) => texts.map((t) => VECTORS[t]);

describe("rankMatches", () => {
  it("scores against the resume and puts the best fit first", async () => {
    const ranked = await rankMatches(
      [match("b"), match("a")],
      new Map([["a", "react job"], ["b", "firmware job"]]),
      "resume",
      fakeEmbed,
    );
    expect(ranked.map((m) => m.id)).toEqual(["a", "b"]);
    expect(ranked[0].score).toBeGreaterThan(0.9);
    expect(ranked[1].score).toBeCloseTo(0);
    expect(ranked.map((m) => m.fit)).toEqual(["strong", "good"]);
  });
});
