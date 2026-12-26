import { describe, expect, it } from "vitest";
import { fitForScore, fitLabels } from "../src/fit.js";

describe("fitLabels", () => {
  it("splits 8 jobs into 2 strong, 4 good, 2 possible", () => {
    expect(fitLabels([0.5, 0.49, 0.48, 0.47, 0.46, 0.45, 0.44, 0.43])).toEqual([
      "strong", "strong", "good", "good", "good", "good", "possible", "possible",
    ]);
  });
  it("always has at least one strong match", () => {
    expect(fitLabels([0.4])).toEqual(["strong"]);
    expect(fitLabels([0.4, 0.3])).toEqual(["strong", "good"]);
  });
  it("handles an empty list", () => {
    expect(fitLabels([])).toEqual([]);
  });
});

describe("fitForScore", () => {
  const today = [0.5, 0.49, 0.48, 0.47, 0.46, 0.45, 0.44, 0.43];
  it("labels a pasted job against today's list", () => {
    expect(fitForScore(0.52, today)).toBe("strong");
    expect(fitForScore(0.46, today)).toBe("good");
    expect(fitForScore(0.40, today)).toBe("possible");
  });
  it("returns null when there is nothing to compare with", () => {
    expect(fitForScore(0.5, [])).toBeNull();
  });
});
