import { describe, expect, it } from "vitest";
import { compactText } from "../src/text.js";

describe("compactText", () => {
  it("swaps typographic characters for plain ones", () => {
    expect(compactText("We’re hiring — you’ll “own” it… • fast\u00a0now")).toBe(`We're hiring - you'll "own" it... - fast now`);
  });
  it("keeps accents and other languages, and caps the length", () => {
    expect(compactText("Café São Paulo 東京")).toBe("Café São Paulo 東京");
    expect(compactText("x".repeat(20), 5)).toBe("xxxxx");
  });
});
