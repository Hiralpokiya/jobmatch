import { describe, expect, it } from "vitest";
import { cosine } from "../src/similarity.js";

describe("cosine", () => {
  it("is 1 for identical vectors", () => {
    expect(cosine([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
  });
  it("is 1 for vectors pointing the same way, whatever their length", () => {
    expect(cosine([1, 1], [5, 5])).toBeCloseTo(1);
  });
  it("is 0 for unrelated (perpendicular) vectors", () => {
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
  });
  it("is -1 for opposite vectors", () => {
    expect(cosine([1, 2], [-1, -2])).toBeCloseTo(-1);
  });
  it("throws if the vectors have different lengths", () => {
    expect(() => cosine([1, 2], [1, 2, 3])).toThrow();
  });
});
