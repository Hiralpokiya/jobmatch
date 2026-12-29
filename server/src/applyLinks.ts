// Adzuna job links go to an Adzuna page that forwards you to the real posting. This follows that
// forward once per job, so the app (and auto-apply) can use the company's own link directly.
// Results are saved (apply_links table) so each job is only looked up once.
import type pg from "pg";

type FetchFn = typeof fetch;

// Company application forms the extension can fill and submit by itself.
export function autoApplicable(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return /^(boards|job-boards)\.greenhouse\.io$/.test(host) || ["jobs.lever.co", "jobs.ashbyhq.com", "apply.workable.com"].includes(host) || u.searchParams.has("gh_jid");
  } catch {
    return false;
  }
}

const isAdzunaHost = (host: string) => /(^|\.)adzuna\.[a-z.]+$/i.test(host);

// "adzuna:5992479240" for an Adzuna link, null for anything else.
export function linkKey(url: string): string | null {
  try {
    const u = new URL(url);
    if (!isAdzunaHost(u.hostname)) return null;
    const id = /\/(?:land\/ad|details)\/(\d+)/.exec(u.pathname)?.[1];
    return id ? `adzuna:${id}` : null;
  } catch {
    return null;
  }
}

// Drops tracking parameters (utm_*, Adzuna's click ids) but keeps ones a posting needs (gh_jid, ids).
export function cleanUrl(url: string): string {
  const u = new URL(url);
  for (const k of [...u.searchParams.keys()]) {
    if (/^(utm_|adobe_mc$|ccuid$|_ccid$|se$|v$|src$|source$)/i.test(k)) u.searchParams.delete(k);
  }
  u.hash = "";
  return u.toString();
}

// A page that forwards with HTML or a script instead of an HTTP redirect.
export function forwardIn(html: string, base: string): string | null {
  const patterns = [
    /<meta[^>]+http-equiv=["']?refresh["']?[^>]+content=["'][^"']*url=([^"'>\s]+)/i,
    /(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i,
    /location\.replace\(\s*["']([^"']+)["']\s*\)/i,
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (m) {
      try { return new URL(m[1].replace(/&amp;/g, "&"), base).toString(); } catch { /* not a link */ }
    }
  }
  return null;
}

// Follows redirects (HTTP, or a meta refresh/script on Adzuna's page) until a page outside Adzuna loads.
// null: it never left Adzuna.
export async function resolveLink(url: string, fetchFn: FetchFn = fetch, maxHops = 8): Promise<string | null> {
  let current = url;
  for (let hop = 0; hop < maxHops; hop++) {
    const res = await fetchFn(current, {
      redirect: "manual",
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36", Accept: "text/html" },
      signal: AbortSignal.timeout(6000),
    });
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    // A page that loads outside Adzuna is the real posting (trackers like appcast redirect on the way).
    if (!isAdzunaHost(new URL(current).hostname)) {
      await res.body?.cancel().catch(() => {});
      return cleanUrl(current);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = (await res.text()).slice(0, 200_000);
    const next = forwardIn(html, current);
    if (!next || next === current) return null;
    current = next;
  }
  return isAdzunaHost(new URL(current).hostname) ? null : cleanUrl(current);
}

export interface LinkStore {
  get(keys: string[]): Promise<Map<string, string | null>>;
  save(key: string, direct: string | null): Promise<void>;
}

export function pgLinkStore(pool: pg.Pool): LinkStore {
  return {
    async get(keys) {
      const { rows } = await pool.query("SELECT link_key, direct_url FROM apply_links WHERE link_key = ANY($1)", [keys]);
      return new Map(rows.map((r) => [r.link_key as string, (r.direct_url as string | null) ?? null]));
    },
    async save(key, direct) {
      await pool.query(
        `INSERT INTO apply_links (link_key, direct_url) VALUES ($1, $2)
         ON CONFLICT (link_key) DO UPDATE SET direct_url = EXCLUDED.direct_url, checked_at = now()`,
        [key, direct],
      );
    },
  };
}

export interface LinkResolver {
  // Direct links for the Adzuna urls given (only those known within budgetMs); the rest keep resolving
  // in the background. pending = how many are still being looked up.
  lookup(urls: string[], budgetMs?: number): Promise<{ direct: Map<string, string>; pending: number }>;
}

export const noLinks: LinkResolver = { lookup: async () => ({ direct: new Map(), pending: 0 }) };

export function linkResolver(store: LinkStore | null, fetchFn: FetchFn = fetch, atOnce = 4): LinkResolver {
  const known = new Map<string, string | null>(); // key -> direct url (null = led nowhere useful)
  const failedAt = new Map<string, number>();     // network errors: try again after an hour
  const running = new Map<string, Promise<void>>();
  const queue: { key: string; url: string; done: () => void }[] = [];
  let active = 0;

  function pump() {
    while (active < atOnce && queue.length) {
      const { key, url, done } = queue.shift()!;
      active++;
      resolveLink(url, fetchFn)
        .then(async (direct) => {
          known.set(key, direct);
          failedAt.delete(key);
          await store?.save(key, direct).catch(() => {});
        })
        .catch(() => failedAt.set(key, Date.now()))
        .finally(() => { active--; running.delete(key); done(); pump(); });
    }
  }

  // Queues one lookup (once, however often it's asked for); resolves when it's finished.
  function start(key: string, url: string) {
    let p = running.get(key);
    if (!p) {
      p = new Promise<void>((done) => queue.push({ key, url, done }));
      running.set(key, p);
      pump();
    }
    return p;
  }

  return {
    async lookup(urls, budgetMs = 4000) {
      const byKey = new Map<string, string>();
      for (const u of urls) { const k = linkKey(u); if (k && !byKey.has(k)) byKey.set(k, u); }
      const missing = [...byKey.keys()].filter((k) => !known.has(k));
      if (missing.length && store) {
        try { for (const [k, v] of await store.get(missing)) known.set(k, v); } catch { /* database busy: look them up */ }
      }
      const todo = [...byKey].filter(([k]) => !known.has(k) && !(Date.now() - (failedAt.get(k) ?? 0) < 3_600_000));
      const waits = todo.map(([k, u]) => start(k, u));
      if (waits.length) await Promise.race([Promise.all(waits), new Promise((r) => setTimeout(r, budgetMs))]);
      const direct = new Map<string, string>();
      for (const [k, u] of byKey) { const d = known.get(k); if (d) direct.set(u, d); }
      return { direct, pending: todo.filter(([k]) => !known.has(k) && !failedAt.has(k)).length };
    },
  };
}
