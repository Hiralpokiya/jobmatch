import { describe, expect, it } from "vitest";
import { profileFromResume } from "../src/resumeProfile.js";

const RESUME = `ALEX RIVERA
San Diego, CA | (619) 555-0142 | alex.rivera@example.com | linkedin.com/in/alex-rivera | github.com/alexr | alexrivera.dev
SUMMARY
Software engineer with React and Node.js.
EXPERIENCE
Example Labs Jun 2025 – Present
EDUCATION
California State University, Fullerton Aug 2024 – May 2026
M.S. in Computer Science, GPA 3.7
`;

describe("profile from resume", () => {
  it("reads contact details, links and education", () => {
    expect(profileFromResume(RESUME)).toEqual({
      firstName: "Alex", lastName: "Rivera",
      email: "alex.rivera@example.com", phone: "(619) 555-0142", city: "San Diego, CA",
      linkedin: "https://linkedin.com/in/alex-rivera", github: "https://github.com/alexr", portfolio: "https://alexrivera.dev",
      school: "California State University, Fullerton", degree: "M.S.", major: "Computer Science", gradDate: "May 2026",
    });
  });

  it("leaves out what it can't find instead of guessing", () => {
    const p = profileFromResume("Experienced engineer\nSkills: React, SQL\n");
    expect(p).toEqual({});
  });

  it("handles a Bachelor's with a different layout", () => {
    const p = profileFromResume("Jordan Lee\njordan@x.io\nEDUCATION\nBachelor of Science in Data Science\nUniversity of Michigan, 2024\n");
    expect(p).toMatchObject({ firstName: "Jordan", lastName: "Lee", email: "jordan@x.io", school: "University of Michigan", gradDate: "2024" });
  });
});
