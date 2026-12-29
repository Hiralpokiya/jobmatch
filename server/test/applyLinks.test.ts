import { describe, expect, it } from "vitest";
import { autoApplicable, cleanUrl, linkKey, linkResolver, resolveLink, type LinkStore } from "../src/applyLinks.js";

const AD = "https://www.adzuna.com/land/ad/123?se=abc&utm_medium=api&v=XYZ";
const redirect = (to: string) => new Response(null, { status: 302, headers: { location: to } });
const html = (body: string) => new Response(body, { status: 200, headers: { "content-type": "text/html" } });

function fakeFetch(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  const fn = (async (url: string | URL) => {
    const u = String(url);
    calls.push(u);
    const key = Object.keys(routes).find((k) => u.startsWith(k));
    if (!key) return html("<h1>The posting</h1>"); // the real page loads
    return routes[key]();
  }) as typeof fetch;
  return { fn, calls };
}

describe("apply links behind Adzuna", () => {
  it("keys only Adzuna links, by ad id", () => {
    expect(linkKey(AD)).toBe("adzuna:123");
    expect(linkKey("https://jobs.lever.co/acme/1")).toBeNull();
  });

  it("follows HTTP redirects to the company's form and drops tracking parameters", async () => {
    const { fn } = fakeFetch({
      "https://www.adzuna.com/land/ad/123": () => redirect("https://click.appcast.io/t/1"),
      "https://click.appcast.io/t/1": () => redirect("https://boards.greenhouse.io/acme/jobs/42?gh_src=x&utm_source=adzuna"),
    });
    const url = await resolveLink(AD, fn);
    expect(url).toBe("https://boards.greenhouse.io/acme/jobs/42?gh_src=x");
    expect(autoApplicable(url!)).toBe(true);
  });

  it("follows a meta-refresh page, and returns null when the link never leaves Adzuna", async () => {
    const { fn } = fakeFetch({
      "https://www.adzuna.com/land/ad/123": () => html(`<meta http-equiv="refresh" content="0;url=https://jobs.lever.co/acme/abc?utm_source=adzuna">`),
    });
    expect(await resolveLink(AD, fn)).toBe("https://jobs.lever.co/acme/abc");
    const stuck = fakeFetch({ "https://www.adzuna.com/land/ad/123": () => html("<p>Job details</p>") });
    expect(await resolveLink(AD, stuck.fn)).toBeNull();
  });

  it("keeps posting ids and removes Adzuna's click ids", () => {
    expect(cleanUrl("https://x.com/job?id=7&utm_term=a&ccuid=1#frag")).toBe("https://x.com/job?id=7");
  });

  it("looks each job up once, saves it, and reuses saved answers", async () => {
    const saved = new Map<string, string | null>([["adzuna:999", "https://jobs.ashbyhq.com/acme/1"]]);
    const store: LinkStore = { get: async (keys) => new Map(keys.filter((k) => saved.has(k)).map((k) => [k, saved.get(k)!])), save: async (k, v) => { saved.set(k, v); } };
    const { fn, calls } = fakeFetch({ "https://www.adzuna.com/land/ad/123": () => redirect("https://jobs.lever.co/acme/2") });
    const r = linkResolver(store, fn);
    const other = "https://www.adzuna.com/land/ad/999?se=1";
    const [a, b] = await Promise.all([r.lookup([AD, other]), r.lookup([AD])]);
    expect(a.direct.get(AD)).toBe("https://jobs.lever.co/acme/2");
    expect(a.direct.get(other)).toBe("https://jobs.ashbyhq.com/acme/1"); // from the database, not fetched
    expect(b.direct.get(AD)).toBe("https://jobs.lever.co/acme/2");
    expect(calls.filter((c) => c.includes("adzuna")).length).toBe(1); // asked twice, looked up once
    expect(saved.get("adzuna:123")).toBe("https://jobs.lever.co/acme/2");
  });

  it("answers within the time budget and keeps going in the background", async () => {
    let release!: () => void;
    const slow = (async (url: string) => {
      if (!String(url).includes("adzuna")) return html("<h1>The posting</h1>");
      await new Promise<void>((r) => (release = r));
      return redirect("https://jobs.lever.co/acme/3");
    }) as unknown as typeof fetch;
    const r = linkResolver(null, slow);
    const first = await r.lookup([AD], 50);
    expect(first).toEqual({ direct: new Map(), pending: 1 });
    release();
    await new Promise((res) => setTimeout(res, 20));
    expect((await r.lookup([AD], 50)).direct.get(AD)).toBe("https://jobs.lever.co/acme/3");
  });
});
