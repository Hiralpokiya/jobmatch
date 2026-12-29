import { describe, expect, it } from "vitest";
import { cleanProfile, cleanWorkHistory } from "../src/profile.js";
import { workHistoryFromResume } from "../src/workHistory.js";

const RESUME = `Hiral Pokiya
EXPERIENCE
Software Engineer | Why So Silver Inc. | Los Angeles, CA | Oct 2026 - Present
Software Engineer & Data Science Intern | Nexowa | Nov 2023 - Jul 2024`;

describe("work history", () => {
  it("keeps only valid entries: title + company, year-month dates, no end date when current", () => {
    expect(cleanWorkHistory([
      { title: "Engineer", company: "Acme", start: "2024-01", end: "2024-13", current: false },  // bad month: dropped
      { title: "Intern", company: "Beta", start: "2023-11", end: "2024-07", current: true },      // current: no end
      { title: "", company: "Gamma", start: "2022-01" },                                           // no title: dropped
      "nonsense",
    ])).toEqual([
      { title: "Engineer", company: "Acme", start: "2024-01", end: "", current: false },
      { title: "Intern", company: "Beta", start: "2023-11", end: "", current: true },
    ]);
  });

  it("is saved with the profile; other unknown keys are still dropped", () => {
    const p = cleanProfile({ firstName: "Hiral", workHistory: [{ title: "Engineer", company: "Acme", start: "2024-01", end: "", current: true }], hacker: "x" });
    expect(p).toEqual({ firstName: "Hiral", workHistory: [{ title: "Engineer", company: "Acme", start: "2024-01", end: "", current: true }] });
  });

  it("reads jobs from the resume and drops any the resume doesn't show", async () => {
    const chat = async () => JSON.stringify({ jobs: [
      { title: "Software Engineer", company: "Why So Silver Inc.", location: "Los Angeles, CA", start: "2026-10", end: null, current: true },
      { title: "Software Engineer & Data Science Intern", company: "Nexowa", location: null, start: "2023-11", end: "2024-07", current: false },
      { title: "Senior Engineer", company: "Google", start: "2020-01", end: "2022-01", current: false }, // not on the resume
    ] });
    const jobs = await workHistoryFromResume(chat, RESUME);
    expect(jobs.map((j) => `${j.title} @ ${j.company}`)).toEqual(["Software Engineer @ Why So Silver Inc.", "Software Engineer & Data Science Intern @ Nexowa"]);
    expect(jobs[0]).toMatchObject({ current: true, end: "", start: "2026-10", location: "Los Angeles, CA" });
  });
});
