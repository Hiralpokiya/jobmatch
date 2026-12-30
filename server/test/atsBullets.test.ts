import { describe, expect, it } from "vitest";
import { atsChecks, atsReport, coreTitle, parseCheck } from "../src/atsCheck.js";
import { addsFacts, applySuggestions, suggestBullets } from "../src/bullets.js";
import { resumePdf } from "../src/pdf.js";
import { extractText, getDocumentProxy } from "unpdf";

const RESUME = `Hiral Pokiya
Fullerton, CA | hiral@example.com | (657) 555-0101 | linkedin.com/in/hiral
SUMMARY
Full-stack software engineer building web apps with React and Python.
EXPERIENCE
Software Engineer, Why So Silver Inc. Oct 2026 – Present
• Built React dashboards used by 300 customers, cutting support tickets by 25%
• Responsible for testing features before release
Software Engineer & Data Science Intern, Nexowa Nov 2023 – Jul 2024
• Worked on data pipelines in Python and PostgreSQL
EDUCATION
M.S. Computer Science, California State University, Fullerton May 2026
SKILLS
React, TypeScript, Python, PostgreSQL, Docker`;

const by = (checks: { id: string }[], id: string) => checks.find((c) => c.id === id) as { status: string; detail: string };

describe("ATS check", () => {
  it("finds the core job title", () => {
    expect(coreTitle("Data Engineer - Hybrid")).toBe("Data Engineer");
    expect(coreTitle("Senior Software Engineer II (Remote)")).toBe("Software Engineer");
  });

  it("checks contact, headings, dates, numbers, verbs and the job title", () => {
    const checks = atsChecks(RESUME, { title: "Software Engineer (Hybrid)" }, { matched: ["React", "Python"], missing: ["Kafka"] });
    expect(by(checks, "contact").status).toBe("pass");
    expect(by(checks, "headings").status).toBe("pass");
    expect(by(checks, "dates").status).toBe("pass");
    expect(by(checks, "title").status).toBe("pass");
    expect(by(checks, "metrics").detail).toContain("1 of 3 bullets");
    expect(by(checks, "verbs").status).toBe("warn");          // "Responsible for", "Worked on"
    expect(by(checks, "keywords").detail).toContain("Missing: Kafka");
  });

  it("flags missing sections, contact details and odd headings", () => {
    const checks = atsChecks("Jane Doe\nMY JOURNEY\n• Did things\nSKILLS\nReact", { title: "Data Engineer" }, { matched: [], missing: [] });
    expect(by(checks, "contact").status).toBe("fail");
    expect(by(checks, "headings").status).toBe("fail");
    expect(by(checks, "headings").detail).toContain("EXPERIENCE");
    expect(by(checks, "title").status).toBe("warn");
  });

  it("reads the generated PDF back like an ATS", async () => {
    const parse = await parseCheck(RESUME);
    expect(parse.status).toBe("pass");
    expect(parse.detail).toContain("1 page");
    const report = await atsReport(RESUME, { title: "Software Engineer" }, { matched: ["React"], missing: [] });
    expect(report.score).toBeGreaterThan(60);
    expect(report.checks.at(-1)?.id).toBe("parse");
  });
});

describe("stronger bullets", () => {
  it("rejects suggestions that add facts", () => {
    const orig = "Worked on data pipelines in Python and PostgreSQL";
    expect(addsFacts(orig, "Built data pipelines in Python and PostgreSQL processing 2M rows", RESUME)).toMatch(/number/);
    expect(addsFacts(orig, "Built data pipelines with Kafka and Python", RESUME)).toMatch(/Kafka/);
    expect(addsFacts(orig, "Built **reliable** data pipelines in Python and PostgreSQL", RESUME)).toMatch(/bolds/);
    expect(addsFacts(orig, "Built data pipelines in Python and PostgreSQL", RESUME)).toBeNull();
    const metric = "Built React dashboards used by 300 customers, cutting support tickets by 25%";
    expect(addsFacts(metric, "Cut support tickets **25%** with React dashboards used by **300** customers", RESUME)).toBeNull();
  });

  it("keeps only safe suggestions for real bullets, and applies the accepted ones", async () => {
    const chat = async () => JSON.stringify({ suggestions: [
      { original: "Worked on data pipelines in Python and PostgreSQL", improved: "Built data pipelines in Python and PostgreSQL", why: "stronger verb" },
      { original: "Responsible for testing features before release", improved: "Tested 50 features before release", why: "metric" }, // invents 50
      { original: "Not a real bullet", improved: "Whatever", why: "" },
    ] });
    const { suggestions, dropped } = await suggestBullets(chat, RESUME, { title: "Data Engineer", description: "pipelines" });
    expect(suggestions.map((s) => s.improved)).toEqual(["Built data pipelines in Python and PostgreSQL"]);
    expect(dropped).toBe(1);
    const updated = applySuggestions(RESUME, suggestions);
    expect(updated).toContain("• Built data pipelines in Python and PostgreSQL");
    expect(updated).not.toContain("Worked on data pipelines");
  });

  it("prints **bold** in the PDF without the asterisks", async () => {
    const pdf = await resumePdf(RESUME.replace("by 25%", "by **25%**"), "R");
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true });
    const out = String(text);
    expect(out).toContain("25%");
    expect(out).not.toContain("**");
  });
});
