// The spec for filters.ts. Read these first: they say exactly what the filters must do.
import { describe, expect, it } from "vitest";
import { evaluate, minYearsRequired } from "../src/filters.js";
import type { Job } from "../src/models.js";

const job = (title = "Software Engineer", description = "", remote = false, location = ""): Job => ({
  source: "greenhouse", externalId: "1", company: "Acme", title, location,
  remote, url: "https://x", description, postedAt: null,
  
});

describe("minYearsRequired", () => {
  it.each([
    ["3+ years of experience", 3],
    ["1-3 years of professional experience", 1],
    ["0 to 2 years", 0],
    ["Founded 25 years ago; 2+ years required", 2],
    ["No experience mentioned", null],
  ])("%s -> %s", (text, expected) => {
    expect(minYearsRequired(text)).toBe(expected);
  });
});

describe("evaluate: titles", () => {
  it.each([
    "Senior Software Engineer", "Sr. Data Engineer", "Staff Engineer",
    "Software Engineer II", "Engineering Manager", "Software Engineer III",
  ])("rejects senior title: %s", (title) => {
    expect(evaluate(job(title)).eligible).toBe(false);
  });

    it("rejects jobs outside the US", () => {
    const r = evaluate(job("Software Engineer", "", false, "Prague"));
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain("outside the US");
  });

  it.each([
    "Software Engineer, New Grad", "Associate Software Engineer",
    "Software Engineer I", "Junior Full Stack Developer",
  ])("keeps early-career title: %s", (title) => {
    const r = evaluate(job(title));
    expect(r.eligible).toBe(true);
    expect(r.reasons).toContain("early-career title");
  });

  it("rejects internships", () => {
    expect(evaluate(job("Software Engineering Intern (Summer 2027)")).reasons).toContain("internship");
  });

  it("rejects non-software roles", () => {
    const r = evaluate(job("Account Executive, Enterprise"));
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain("not a software/data role");
  });
});          

  it("rejects hardware roles", () => {
    const r = evaluate(job("Firmware Engineer"));
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain("hardware/low-level role");
  });

describe("evaluate: description blockers", () => {
  it.each([
    ["Active TS/SCI security clearance required.", "requires security clearance"],
    ["Must be a U.S. citizen due to ITAR.", "requires US citizenship"],
    ["We will not sponsor visas for this role.", "states no visa sponsorship"],
    ["Applicants must be authorized to work without sponsorship.", "states no visa sponsorship"],
    ["Requires 4+ years with Python.", "asks for 4+ years"],
  ])("%s", (description, reason) => {
    const r = evaluate(job("Software Engineer", description));
    expect(r.eligible).toBe(false);
    expect(r.reasons).toContain(reason);
  });

  it("offering sponsorship is NOT a blocker", () => {
    expect(evaluate(job("Software Engineer", "We sponsor H-1B visas.")).eligible).toBe(true);
  });
});
