import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";
import { cleanProfile, type Profile, type ProfileStore } from "../src/profile.js";
import type { ApplicationsStore } from "../src/applications.js";
import type { ResumeStore } from "../src/resumes.js";
import type { ConnectionStore } from "../src/connections.js";

function memoryProfile(): ProfileStore {
  let saved: Profile = {};
  return { async get() { return saved; }, async save(p) { saved = p; return p; } };
}

async function call(app: ReturnType<typeof createApp>, method: string, body?: unknown) {
  const server = app.listen(0);
  const { port } = server.address() as { port: number };
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/profile`, {
      method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

describe("profile", () => {
  it("keeps only known fields, trimmed", () => {
    expect(cleanProfile({ firstName: "  Ada ", password: "x", email: 42, needsSponsorship: "Yes" }))
      .toEqual({ firstName: "Ada", needsSponsorship: "Yes" });
  });

  it("saves and reads it back through the API", async () => {
    const app = createApp(undefined, undefined, undefined, {} as ApplicationsStore, {} as ResumeStore, {
      profile: memoryProfile(), connections: {} as ConnectionStore,
    });
    expect((await call(app, "GET")).body).toEqual({});
    const saved = await call(app, "PUT", { firstName: "Ada", lastName: "Lovelace", secret: "nope" });
    expect(saved.body).toEqual({ firstName: "Ada", lastName: "Lovelace" });
    expect((await call(app, "GET")).body).toEqual({ firstName: "Ada", lastName: "Lovelace" });
  });
});
