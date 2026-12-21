import { readFileSync } from "node:fs";

export const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8"));

// A fake fetch: returns saved JSON for matching URLs, or an error status.
// This is "mocking": the code under test can't tell it isn't the real internet.
export function fakeFetch(routes: Record<string, unknown | number>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    for (const [fragment, body] of Object.entries(routes)) {
      if (url.includes(fragment)) {
        return typeof body === "number"
          ? new Response(null, { status: body })
          : new Response(JSON.stringify(body), { status: 200 });
      }
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
}
