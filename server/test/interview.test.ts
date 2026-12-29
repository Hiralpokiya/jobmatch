import { describe, expect, it } from "vitest";
import { gradeAnswer, makeQuestions } from "../src/interview.js";
import { createApp } from "../src/server.js";
import { memoryResumes, testDeps } from "./helpers.js";

const RESUME = "Software Engineer at Why So Silver Inc. Built React and Node.js features. Designed a PostgreSQL data warehouse.";

describe("question sets and feedback", () => {
  it("keeps the requested number and fills in sensible defaults", async () => {
    const chat = async () => JSON.stringify({ questions: [
      { question: "Explain SQL window functions.", type: "technical", skill: "SQL", difficulty: "hard" },
      { question: "Tell me about a bug you caught.", type: "behavioral", skill: null },
      { question: "", type: "technical" },                        // empty: dropped
      { question: "What is an index?", type: "weird", difficulty: "extreme" },
    ] });
    const qs = await makeQuestions(chat, { title: "Data Engineer" }, RESUME, { kind: "mixed", count: 2 });
    expect(qs).toEqual([
      { question: "Explain SQL window functions.", type: "technical", skill: "SQL", difficulty: "hard" },
      { question: "Tell me about a bug you caught.", type: "behavioral", skill: null, difficulty: "medium" },
    ]);
  });

  it("clamps the score and trims the feedback", async () => {
    const chat = async () => "```json\n" + JSON.stringify({ score: 9, verdict: "Strong", strengths: ["clear", "correct", "structured", "extra"], improve: [], betterAnswer: "Use your warehouse project.", followUp: "" }) + "\n```";
    const f = await gradeAnswer(chat, { question: "q", answer: "a", context: { title: "x" } }, RESUME);
    expect(f.score).toBe(5);
    expect(f.strengths).toHaveLength(3);
    expect(f.followUp).toBeNull();
    await expect(gradeAnswer(async () => "no json", { question: "q", answer: "a", context: { title: "x" } }, RESUME)).rejects.toThrow(/expected format/);
  });
});

describe("interview practice API", () => {
  async function setup() {
    const resumes = memoryResumes();
    const r = await resumes.create("Main", null, RESUME);
    await resumes.activate(r.id);
    const prompts: string[] = [];
    const app = createApp({
      ...testDeps(),
      resumes: () => resumes,
      lookupJob: async (id) => (id === "lever:1" ? { source: "lever", externalId: "1", company: "Acme", title: "Backend Engineer", location: "", remote: false, url: "", description: "We use Go, Kafka and PostgreSQL. ".repeat(5), postedAt: null } : null),
      chat: () => async (system: string, user: string) => {
        prompts.push(user);
        if (system.startsWith("You are an interviewer preparing")) return JSON.stringify({ questions: [{ question: "How does Kafka guarantee ordering?", type: "technical", skill: "Kafka", difficulty: "medium" }] });
        return JSON.stringify({ score: 3, verdict: "OK", strengths: ["clear"], improve: ["mention partitions"], betterAnswer: "Explain partitions and keys.", followUp: "What about consumer groups?" });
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

  it("practises for one of your jobs, a role, or skills", async () => {
    const { app, prompts } = await setup();
    const job = await post(app, "/api/interview/questions", { jobId: "lever:1", kind: "technical" });
    expect(job.body.questions[0].skill).toBe("Kafka");
    expect(job.body.context).toMatchObject({ title: "Backend Engineer", company: "Acme" });
    expect(prompts[0]).toContain("We use Go, Kafka and PostgreSQL.");
    await post(app, "/api/interview/questions", { title: "Junior data engineer" });
    expect(prompts[1]).toContain("Mock interview for: Junior data engineer");
    await post(app, "/api/interview/questions", { skills: ["SQL", "React"], difficulty: "hard" });
    expect(prompts[2]).toContain("Ask only about these skills: SQL, React");
    expect(prompts[2]).toContain("Difficulty: hard");
    expect((await post(app, "/api/interview/questions", {})).status).toBe(400);
    expect((await post(app, "/api/interview/questions", { jobId: "nope:1" })).status).toBe(400);
  });

  it("grades an answer against the same job", async () => {
    const { app, prompts } = await setup();
    expect((await post(app, "/api/interview/grade", { question: "q", answer: "" })).status).toBe(400);
    const g = await post(app, "/api/interview/grade", { question: "How does Kafka guarantee ordering?", answer: "Per partition, using keys.", context: { title: "Backend Engineer", company: "Acme", description: "Go, Kafka" } });
    expect(g.body).toMatchObject({ score: 3, followUp: "What about consumer groups?" });
    expect(prompts.at(-1)).toContain("Per partition, using keys.");
    expect(prompts.at(-1)).toContain("Backend Engineer at Acme");
  });

  it("has its own daily allowance (a mock interview needs several AI calls)", async () => {
    const { app } = await setup();
    for (let i = 0; i < 8; i++) expect((await post(app, "/api/interview/questions", { title: "Role" })).status).toBe(200); // more than the 5 for tailoring
  });
});
