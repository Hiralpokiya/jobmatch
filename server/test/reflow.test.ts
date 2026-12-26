import { describe, expect, it } from "vitest";
import { reflowResume } from "../src/reflow.js";

describe("reflowResume", () => {
  it("joins a sentence the PDF wrapped after a comma", () => {
    expect(reflowResume("pipelines with React,\nTypeScript, Node.js, and PostgreSQL."))
      .toBe("pipelines with React, TypeScript, Node.js, and PostgreSQL.");
  });

  it("joins when the next line starts lowercase", () => {
    expect(reflowResume("• Review pull requests before changes are\nmerged."))
      .toBe("• Review pull requests before changes are merged.");
  });

  it("keeps headings, bullets and job lines on their own lines", () => {
    const text = "SUMMARY\nSoftware engineer.\nEXPERIENCE\nWhy So Silver Inc Oct 2026 – Present\nSoftware Engineer\n• Built features.\n• Tested them.";
    expect(reflowResume(text)).toBe(text);
  });

  it("does not join after a finished sentence", () => {
    expect(reflowResume("Built an app.\nTypeScript is great.")).toBe("Built an app.\nTypeScript is great.");
  });
});
