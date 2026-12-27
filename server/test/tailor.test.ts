import { describe, expect, it } from "vitest";
import { extractSkills, keywordReport } from "../src/keywords.js";
import { findNewClaims, tailorResume } from "../src/tailor.js";

const RESUME = `HIRAL TEST
SKILLS
Languages: TypeScript, Python, SQL
Backend: Node.js, Express.js, PostgreSQL
EXPERIENCE
Acme Inc Jan 2024 – Present
• Built REST APIs in Node.js that cut page load time by 30%.`;

describe("keywords", () => {
  it("finds skills with their usual spellings", () => {
    expect(extractSkills("We use ReactJS, node, Postgres and k8s")).toEqual(["React", "Node.js", "PostgreSQL", "Kubernetes"]);
  });
  it("doesn't confuse Java with JavaScript", () => {
    expect(extractSkills("JavaScript developer")).toEqual(["JavaScript"]);
  });
  it("reports matched and missing skills", () => {
    const r = keywordReport(RESUME, "Looking for TypeScript, React and PostgreSQL experience");
    expect(r).toEqual({ matched: ["TypeScript", "PostgreSQL"], missing: ["React"], coverage: 0.67 });
  });
});

describe("findNewClaims", () => {
  it("passes text that only reuses resume facts", () => {
    expect(findNewClaims(RESUME, "• Cut page load time by 30% with Node.js REST APIs.")).toEqual([]);
  });
  it("doesn't glue a heading onto a company name on the next line", () => {
    expect(findNewClaims(RESUME, "EXPERIENCE\nAcme Inc Jan 2024 – Present")).toEqual([]);
  });

  it("flags invented numbers, skills and companies", () => {
    const flags = findNewClaims(RESUME, "• Led a team at Globex Corp and improved revenue by 45% using Kubernetes.");
    expect(flags).toEqual([
      'Number "45%" isn\'t in your resume',
      'Skill "Kubernetes" isn\'t in your resume',
      '"Globex Corp" isn\'t in your resume',
    ]);
  });
});

describe("tailorResume", () => {
  it("sends the rules + job + resume and returns the checked result", async () => {
    let sent = "";
    const fakeChat = async (system: string, user: string) => {
      sent = system + user;
      return "```\nHIRAL TEST\n• Built REST APIs in Node.js using React.\n```";
    };
    const r = await tailorResume(RESUME, { title: "SWE", company: "Stripe", description: "React, Node.js" }, fakeChat);
    expect(sent).toContain("Never invent");
    expect(sent).toContain("ORIGINAL RESUME");
    expect(r.text).toBe("HIRAL TEST\n• Built REST APIs in Node.js using React."); // code fences removed
    expect(r.flags).toEqual(['Skill "React" isn\'t in your resume']);
    expect(r.report.missing).toEqual(["React"]);
  });
});

import { draftAnswers } from "../src/answers.js";

describe("draftAnswers", () => {
  it("returns one checked answer per question, in order", async () => {
    const fakeChat = async () => '```json\n{"answers": ["I built REST APIs in Node.js \u2014 and enjoyed it.", "[Write this one yourself: your resume doesn\'t cover it]", "I scaled revenue 300% with Kubernetes."]}\n```';
    const r = await draftAnswers(["Why us?", "Salary?", "Proudest work?"], RESUME, { company: "Stripe", title: "SWE", description: "" }, fakeChat);
    expect(r.map((a) => a.question)).toEqual(["Why us?", "Salary?", "Proudest work?"]);
    expect(r[0]).toEqual({ question: "Why us?", answer: "I built REST APIs in Node.js, and enjoyed it.", flags: [] }); // em dash removed
    expect(r[1].flags).toEqual([]);
    expect(r[2].flags).toEqual(['Number "300%" isn\'t in your resume', 'Skill "Kubernetes" isn\'t in your resume']);
  });

  it("explains a malformed AI reply", async () => {
    await expect(draftAnswers(["Q"], RESUME, { company: "", title: "", description: "" }, async () => "not json")).rejects.toThrow(/format/);
  });
});

import { openAIChat } from "../src/tailor.js";

describe("openAIChat", () => {
  it("turns Node's vague 'fetch failed' into a clear message", async () => {
    const offline = (async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
    }) as unknown as typeof fetch;
    await expect(openAIChat("key", offline)("sys", "user")).rejects.toThrow("Couldn't reach OpenAI (ENOTFOUND)");
  });
});
