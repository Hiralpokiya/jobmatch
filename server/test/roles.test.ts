import { describe, expect, it } from "vitest";
import { roleOf } from "../src/roles.js";

describe("roleOf", () => {
  it.each([
    ["Software Engineer, New Grad", "Software Engineering"],
    ["Full Stack Developer", "Software Engineering"],
    ["Site Reliability Engineer", "Software Engineering"],
    ["Data Engineer", "Data Engineering & Analytics"],
    ["Data Analyst, Growth", "Data Engineering & Analytics"],
    ["Machine Learning Engineer", "Data Science & ML"],
    ["Software Engineer, Machine Learning", "Data Science & ML"],
    ["Firmware Engineer", "Hardware & Electrical"],
    ["Embedded Software Engineer", "Hardware & Electrical"],
    ["Product Designer", "Design (UX/UI)"],
    ["Data Product Manager", "Product Management"],
    ["Account Executive, Enterprise", "Sales & BD"],
    ["Senior Recruiter", "Human Resources"],
    ["Security Engineer", "Security"],
    ["Office Coordinator", "Other"],
  ])("%s -> %s", (title, expected) => {
    expect(roleOf(title)).toBe(expected);
  });
});
