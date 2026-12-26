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

import { htmlToReadableText } from "../src/text.js";

describe("htmlToReadableText", () => {
  it("keeps paragraphs, headings and bullets", () => {
    const html = "&lt;h3&gt;What you'll do&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Build &lt;b&gt;React&lt;/b&gt; apps&lt;/li&gt;&lt;li&gt;Ship&lt;/li&gt;&lt;/ul&gt;&lt;p&gt;Benefits&lt;/p&gt;&lt;p&gt;&lt;br&gt;&lt;/p&gt;&lt;p&gt;&lt;br&gt;&lt;/p&gt;&lt;p&gt;Apply now.&lt;/p&gt;";
    expect(htmlToReadableText(html)).toBe("What you'll do\n\n• Build React apps\n\n• Ship\n\nBenefits\n\nApply now.");
  });
});
