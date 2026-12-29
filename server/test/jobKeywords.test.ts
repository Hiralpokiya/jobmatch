import { describe, expect, it } from "vitest";
import { jobKeywords, onResume } from "../src/jobKeywords.js";
import { createApp } from "../src/server.js";
import { memoryResumes, testDeps } from "./helpers.js";

const RESUME = "Built React and Node.js microservice APIs. Set up CI/CD pipelines with GitHub Actions. Designed PostgreSQL data models.";
const JD = "We build microservices in TypeScript and Go on AWS. You'll own CI/CD pipelines, data modeling, A/B testing and Kafka streams. Experience with React is a plus. ".repeat(2);

describe("is a keyword on the resume?", () => {
  it("ignores case, punctuation and simple plurals; whole words only", () => {
    expect(onResume("Microservices", RESUME)).toBe(true);      // resume says "microservice"
    expect(onResume("CI/CD pipelines", RESUME)).toBe(true);
    expect(onResume("ci-cd", RESUME)).toBe(true);
    expect(onResume("data modeling", RESUME)).toBe(false);     // "data models" is not "data modeling"
    expect(onResume("Go", "Google Cloud")).toBe(false);         // not inside another word
    expect(onResume("C++", "C, C++ and Java")).toBe(true);
  });
});

describe("all the keywords a job asks for", () => {
  it("adds the AI's keywords to the known tools list, without duplicates", async () => {
    const chat = async () => JSON.stringify(["microservices", "TypeScript", "CI/CD pipelines", "data modeling", "A/B testing", "Kafka", "react"]);
    const k = await jobKeywords(RESUME, { title: "Backend Engineer", description: JD }, chat);
    expect(k.ai).toBe(true);
    expect(k.matched.map((s) => s.toLowerCase())).toEqual(expect.arrayContaining(["react", "microservices", "ci/cd"]));
    expect(k.missing).toEqual(expect.arrayContaining(["TypeScript", "data modeling", "A/B testing", "Kafka"]));
    const all = [...k.matched, ...k.missing].map((s) => s.toLowerCase());
    expect(all.filter((s) => s === "react")).toHaveLength(1);    // "react" from the AI = "React" from the list
    expect(all.filter((s) => s === "typescript")).toHaveLength(1);
    expect(all).not.toContain("ci/cd pipelines");               // "CI/CD" is already there
  });

  it("still works when the AI is down or not set up", async () => {
    const other = `${JD} Also Terraform.`; // a description the AI hasn't seen (its keywords are cached per description)
    const down = await jobKeywords(RESUME, { title: "x", description: other }, async () => { throw new Error("503"); });
    const none = await jobKeywords(RESUME, { title: "x", description: other }, null);
    expect(down.ai).toBe(false);
    expect(none.missing).toEqual(down.missing);
    expect(none.missing.length).toBeGreaterThan(0);              // the known list still finds AWS, Kafka...
  });
});

describe("tailoring a pasted job", () => {
  async function setup() {
    const resumes = memoryResumes();
    const r = await resumes.create("Main", null, RESUME);
    await resumes.activate(r.id);
    const prompts: string[] = [];
    const app = createApp({
      ...testDeps(),
      resumes: () => resumes,
      chat: () => async (system: string, user: string) => {
        if (system.startsWith("List the keywords")) return JSON.stringify(["data modeling", "A/B testing"]);
        prompts.push(user);
        return "Tailored resume text";
      },
    });
    return { app, prompts };
  }
  async function post(app: ReturnType<typeof createApp>, path: string, body: unknown) {
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    } finally {
      server.close();
    }
  }

  it("finds the keywords, then tailors with only the missing ones you confirm", async () => {
    const { app, prompts } = await setup();
    expect((await post(app, "/api/tailor/keywords", { description: "too short" })).status).toBe(400);
    const k = await post(app, "/api/tailor/keywords", { title: "Data Engineer", company: "Acme", description: JD });
    expect(k.body.missing).toEqual(expect.arrayContaining(["data modeling", "A/B testing"]));
    const t = await post(app, "/api/tailor", {
      title: "Data Engineer", company: "Acme", description: JD,
      confirmed: [{ skill: "data modeling", note: "warehouse project" }, { skill: "React" }, { skill: "Rust" }], // React: already on it; Rust: not asked for
    });
    expect(t.status).toBe(200);
    expect(t.body.text).toBe("Tailored resume text");
    expect(prompts[0]).toContain("- data modeling: warehouse project");
    expect(prompts[0]).not.toContain("- React");
    expect(prompts[0]).not.toContain("Rust");
  });
});
