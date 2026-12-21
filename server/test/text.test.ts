import { describe, expect, it } from "vitest";
import { htmlToText, looksRemote } from "../src/text.js";

describe("htmlToText", () => {
  it("strips escaped HTML into plain text", () => {
    expect(htmlToText("&lt;p&gt;Hello &lt;b&gt;world&lt;/b&gt;&lt;/p&gt;")).toBe("Hello world");
  });
  it("handles empty input", () => {
    expect(htmlToText(undefined)).toBe("");
  });
});

describe("looksRemote", () => {
  it("detects remote in any part", () => {
    expect(looksRemote("Remote - US")).toBe(true);
    expect(looksRemote("Irvine, CA", null)).toBe(false);
  });
});
