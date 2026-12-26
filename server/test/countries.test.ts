import { describe, expect, it } from "vitest";
import { detectCountries } from "../src/countries.js";

describe("detectCountries", () => {
  it.each([
    ["New York, NY", ["United States"]],
    ["San Francisco, California", ["United States"]],
    ["Remote - US", ["United States"]],
    ["Albuquerque, New Mexico", ["United States"]],
    ["London, UK", ["United Kingdom"]],
    ["Bengaluru", ["India"]],
    ["Toronto, ON", ["Canada"]],
    ["Prague", ["Czech Republic"]],
    ["Remote - EMEA", ["Europe (region)"]],
    ["Remote", []],
    ["", []],
  ])("%s -> %j", (text, expected) => {
    expect(detectCountries(text)).toEqual(expected);
  });

  it("finds every country in a multi-location posting", () => {
    expect(detectCountries("Seattle, WA; Vancouver, BC")).toEqual(["United States", "Canada"]);
  });
});
