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
    expect(ranked[0].similarity).toBeGreaterThan(0.9);
    expect(ranked[1].similarity).toBeCloseTo(0);
    expect(ranked.map((m) => m.fit)).toEqual(["strong", "good"]);
  });
});

describe("rankMatches with skills", () => {
  it("a job that reads like you but needs tools you don't have can't be Strong", async () => {
    const resume = "Full-stack engineer: TypeScript, React, Node.js, PostgreSQL";
    const ids = ["ruby", "ts1", "ts2", "ts3", "ts4", "ts5", "ts6", "ts7"];
    const texts = new Map(ids.map((id) => [id, id === "ruby"
      ? "Full-stack engineer: Ruby, React Native, Kotlin, Swift, PostgreSQL"
      : "Full-stack engineer: TypeScript, React, Node.js, PostgreSQL"]));
    // The Ruby job gets the HIGHEST text similarity on purpose.
    const embed = async (t: string[]) => t.map((x, i) => (i === 0 ? [1, 0] : x.includes("Ruby") ? [1, 0] : [0.8, 0.6]));
    const ranked = await rankMatches(ids.map(match), texts, resume, embed);
    const ruby = ranked.find((m) => m.id === "ruby")!;
    expect(ruby.skills).toMatchObject({ matched: 1, total: 5 });
    expect([...ruby.skills!.missing].sort()).toEqual(["Kotlin", "React Native", "Ruby", "Swift"]);
    expect(ruby.fit).not.toBe("strong");
    expect(ranked[0].id).not.toBe("ruby");
  });
});

describe("ranking while some jobs are still being scored", () => {
  it("ranks every job, using skills alone for the ones without a score yet", async () => {
    const { rankMatches } = await import("../src/rank.js");
    const mk = (id: string, title: string) => ({ id, company: "X", title, location: "", locations: [], postings: [], url: "", postedAt: null, reasons: [] }) as never;
    const texts = new Map([["a", "React TypeScript Node.js"], ["b", "Java Spring Kotlin Scala"], ["c", "React Node.js PostgreSQL"]]);
    const ranked = await rankMatches([mk("a", "A"), mk("b", "B"), mk("c", "C")], texts, "React TypeScript Node.js PostgreSQL", async (t) => t.map(() => [1, 0]),
      async (t) => t.map((x) => (x.startsWith("Java") ? null : [1, 0])));
    expect(ranked).toHaveLength(3);
    expect(ranked.at(-1)!.id).toBe("b");                       // no skills in common -> last
    expect(ranked.find((m) => m.id === "b")!.similarity).toBeUndefined();
  });
});
