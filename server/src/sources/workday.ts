// Workday career sites (NVIDIA, Micron, KLA, Fiserv... hundreds of large companies).
// Every "https://{tenant}.{wdN}.myworkdayjobs.com/{site}" careers page loads its jobs from a JSON endpoint:
//   POST /wday/cxs/{tenant}/{site}/jobs   {"limit":20,"offset":0,"searchText":"","appliedFacets":{}}
//     -> { total, jobPostings: [{ title, externalPath, locationsText, postedOn: "Posted 3 Days Ago" }] }
//   GET  /wday/cxs/{tenant}/{site}{externalPath}
//     -> { jobPostingInfo: { title, jobDescription (HTML), location, additionalLocations, startDate, timeType, externalUrl } }
// It is the same data the public careers page shows. Not officially documented, so this source is careful:
// at most 20 per page (Workday rejects more), a cap on pages and detail calls, and one company at a time per board.
//
// Big companies have thousands of jobs, so only TECH roles posted in the last 3 weeks are opened for details.
import type { Fetcher, Job } from "../models.js";
import { htmlToReadableText as htmlToText } from "../text.js";
import { roleOf } from "../roles.js";
import { mapLimit } from "../limit.js";

const PAGE = 20;
const MAX_PAGES = Number(process.env.WORKDAY_MAX_PAGES ?? 5);        // 100 newest postings per company
const MAX_DETAILS = Number(process.env.WORKDAY_MAX_DETAILS ?? 20);    // details opened per company
const GAP_MS = () => Number(process.env.WORKDAY_GAP_MS ?? 400);       // between ANY two Workday requests
const RETRY_MS = () => Number(process.env.WORKDAY_RETRY_MS ?? 5000);  // wait after "429 Too Many Requests"
const GIVE_UP_AFTER = 3;                                              // companies refusing us before we stop asking

// Workday answers "429 Too Many Requests" when asked too fast, and may refuse cloud servers outright.
// So: one Workday request at a time with a gap, a retry after waiting, and after a few companies refuse,
// the rest are skipped for this run (asking 30 more companies would only get more refusals).
let nextSlot = 0;
let refusals = 0;
export function resetWorkday() {
  refusals = 0;
}
export class WorkdayRefused extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function politely(fetchFn: typeof fetch, url: string, init: RequestInit): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const wait = nextSlot - Date.now();
    nextSlot = Math.max(Date.now(), nextSlot) + GAP_MS();
    if (wait > 0) await sleep(wait);
    const res = await fetchFn(url, { ...init, signal: AbortSignal.timeout(20_000) });
    if (res.status !== 429 || attempt === 2) return res;
    const after = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 20_000) : RETRY_MS());
  }
}
const MAX_AGE_DAYS = 21;
const TECH = new Set(["Software Engineering", "Data Engineering & Analytics", "Data Science & ML", "Design (UX/UI)", "Product Management", "Security", "IT Operations"]);

export interface WorkdaySite {
  host: string;   // "nvidia.wd5.myworkdayjobs.com"
  tenant: string; // "nvidia"
  site: string;   // "NVIDIAExternalCareerSite"
}

// Board names are stored as "nvidia.wd5/NVIDIAExternalCareerSite".
export function siteFromBoard(board: string): WorkdaySite | null {
  const m = /^([a-z0-9-]+)\.(wd\d+)\/([^/]+)$/i.exec(board.trim());
  return m ? { host: `${m[1]}.${m[2]}.myworkdayjobs.com`.toLowerCase(), tenant: m[1].toLowerCase(), site: m[3] } : null;
}

// "https://kla.wd1.myworkdayjobs.com/en-US/Search/job/Milpitas-CA/Software-Engineer_2531" ->
//   board "kla.wd1/Search", job "Software-Engineer_2531"
export function workdayFromUrl(raw: string): { board: string; jobId: string | null } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const m = /^([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com$/i.exec(u.hostname);
  if (!m) return null;
  const parts = u.pathname.split("/").filter(Boolean);
  if (/^[a-z]{2}-[A-Z]{2}$/.test(parts[0] ?? "")) parts.shift(); // locale like "en-US"
  const site = parts[0];
  if (!site || site === "wday") return null;
  const jobAt = parts.indexOf("job");
  const jobId = jobAt >= 0 ? parts[parts.length - 1] : null;
  return { board: `${m[1].toLowerCase()}.${m[2].toLowerCase()}/${site}`, jobId: jobId && jobId !== "job" ? jobId : null };
}

// "Posted Today" 0, "Posted Yesterday" 1, "Posted 5 Days Ago" 5, "Posted 30+ Days Ago" 30
export function daysAgo(postedOn?: string): number | null {
  if (!postedOn) return null;
  if (/today/i.test(postedOn)) return 0;
  if (/yesterday/i.test(postedOn)) return 1;
  const n = /(\d+)\+?\s*days?/i.exec(postedOn);
  return n ? Number(n[1]) : null;
}

interface Posting {
  title: string;
  externalPath: string;
  locationsText?: string;
  postedOn?: string;
}

interface Detail {
  jobPostingInfo?: {
    title?: string;
    jobDescription?: string;
    location?: string;
    additionalLocations?: string[];
    startDate?: string; // "2026-12-23"
    timeType?: string;
    remoteType?: string;
    externalUrl?: string;
    jobReqId?: string;
  };
}

const HEADERS = { "Content-Type": "application/json", Accept: "application/json" };

export function normalize(company: string, s: WorkdaySite, p: Posting, d: Detail | null, now = Date.now()): Job {
  const info = d?.jobPostingInfo ?? {};
  const locations = [info.location ?? p.locationsText ?? "", ...(info.additionalLocations ?? [])].filter(Boolean);
  const days = daysAgo(p.postedOn);
  const postedAt = info.startDate && !Number.isNaN(Date.parse(info.startDate))
    ? new Date(`${info.startDate}T12:00:00Z`)
    : days !== null ? new Date(now - days * 86_400_000) : null;
  const description = info.jobDescription ? htmlToText(info.jobDescription) : "";
  const text = `${locations.join(" ")} ${info.remoteType ?? ""} ${description.slice(0, 2000)}`;
  return {
    source: "workday",
    externalId: p.externalPath.split("/").filter(Boolean).pop() ?? p.externalPath,
    company,
    title: (info.title ?? p.title).trim(),
    location: locations.join(" · "),
    remote: /\bremote\b/i.test(`${locations.join(" ")} ${info.remoteType ?? ""}`) || /fully remote|100% remote/i.test(text),
    url: info.externalUrl ?? `https://${s.host}/${s.site}${p.externalPath}`,
    description,
    postedAt,
  };
}

export const fetchJobs: Fetcher = async (board, company, fetchFn = fetch, want, known) => {
  const s = siteFromBoard(board);
  if (!s) throw new Error(`bad Workday board "${board}"`);
  const api = `https://${s.host}/wday/cxs/${s.tenant}/${s.site}`;
  if (refusals >= GIVE_UP_AFTER) throw new WorkdayRefused("skipped, Workday is refusing this server right now");

  // 1. Newest postings, page by page, until a whole page is older than 3 weeks.
  const wanted: Posting[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await politely(fetchFn, `${api}/jobs`, {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ appliedFacets: {}, limit: PAGE, offset: page * PAGE, searchText: "" }),
    });
    if (!res.ok) {
      if (page === 0) {
        if (res.status === 429 || res.status === 403) refusals++;
        throw new Error(`HTTP ${res.status}`);
      }
      break;
    }
    const body = (await res.json()) as { total?: number; jobPostings?: Posting[] };
    const postings = body.jobPostings ?? [];
    for (const p of postings) {
      const days = daysAgo(p.postedOn);
      const postedAt = days === null ? null : new Date(Date.now() - days * 86_400_000);
      const ok = want ? want({ title: p.title, postedAt }) : (days === null || days <= MAX_AGE_DAYS) && TECH.has(roleOf(p.title));
      if (ok) wanted.push(p);
    }
    const allOld = postings.length > 0 && postings.every((p) => (daysAgo(p.postedOn) ?? 0) > MAX_AGE_DAYS);
    if (postings.length < PAGE || allOld || (body.total !== undefined && (page + 1) * PAGE >= body.total)) break;
  }

  // 2. Details (description, exact date, all locations) for the chosen ones, a few at a time.
  const chosen = wanted.slice(0, MAX_DETAILS);
  return mapLimit(chosen, 2, async (p) => {
    const before = known?.("workday", p.externalPath.split("/").filter(Boolean).pop() ?? p.externalPath);
    if (before?.description) return before;
    try {
      const res = await politely(fetchFn, `${api}${p.externalPath}`, { headers: { Accept: "application/json" } });
      return normalize(company, s, p, res.ok ? ((await res.json()) as Detail) : null);
    } catch {
      return normalize(company, s, p, null); // no details: still list it, with title/location/date
    }
  });
};
