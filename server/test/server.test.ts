import { describe, expect, it } from "vitest";
import { app } from "../src/server.js";

describe("API", () => {
  it("GET /health", async () => {
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    expect(await res.json()).toEqual({ ok: true });
    server.close();
  });
});
