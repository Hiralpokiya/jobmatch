import { describe, expect, it } from "vitest";
import { collect } from "../src/collect.js";
import { fakeFetch, fixture } from "./helpers.js";

describe("collect", () => {
  it("keeps going when one company fails", async () => {
    const { jobs, errors } = await collect(
      [
        { name: "Good Co", ats: "greenhouse", board: "good" },
        { name: "Broken Co", ats: "greenhouse", board: "broken" },
      ],
      fakeFetch({ "boards/good/": fixture("greenhouse.json"), "boards/broken/": 500 }),
    );
    expect(jobs).toHaveLength(2);
    expect(errors).toEqual(["Broken Co: Greenhouse broken: HTTP 500"]);
  });
});
