// SimplifyJobs' public job lists on GitHub (New-Grad-Positions, Summer-Internships): community-kept lists of
// entry-level jobs from hundreds of companies, updated daily. Each entry has the company, title, locations,
// the link to apply, when it was posted, and whether the company sponsors visas. No descriptions.
//
// Two uses:
//   1. each open entry becomes a job (useful for companies on Workday, Oracle, iCIMS... we can't collect directly)
//   2. links to Greenhouse / Lever / Ashby boards tell us which companies to add to the collector
//      ("auto-discovered"), which then brings their full job boards with descriptions.
import type { Job } from "../models.js";
import type { Company } from "../collect.js";
import { workdayFromUrl } from "./workday.js";

export interface ListSource {
  name: string;
  kind: "newgrad" | "internship";
  url: string;
}

export interface SimplifyEntry {
  id: string;
  company_name: string;
  title: string;
  locations?: string[];
  url: string;
  date_posted?: number; // Unix seconds
  active?: boolean;
  is_visible?: boolean;
  sponsorship?: string; // "Offers Sponsorship" | "Does Not Offer Sponsorship" | "U.S. Citizenship is Required" | "Other"
  degrees?: string[];
  terms?: string[];
}

const DAY = 86_400_000;

// Open, visible entries posted in the last `maxAgeDays` days.
export function openEntries(entries: SimplifyEntry[], maxAgeDays = 30, now = Date.now()): SimplifyEntry[] {
  return entries.filter((e) =>
    e.active !== false && e.is_visible !== false && e.url && e.title && e.company_name &&
    (!e.date_posted || now - e.date_posted * 1000 <= maxAgeDays * DAY));
}

// The sponsorship flag, written the way job descriptions say it, so the usual visa rules apply to it.
function sponsorshipSentence(s?: string): string {
  if (s === "Does Not Offer Sponsorship") return "This role does not offer sponsorship.";
  if (s === "U.S. Citizenship is Required") return "U.S. citizenship is required.";
  if (s === "Offers Sponsorship") return "This role offers visa sponsorship.";
  return "";
}

export function toJobs(entries: SimplifyEntry[], list: ListSource): Job[] {
  return entries.map((e) => {
    const company = e.company_name.trim();
    const locations = (e.locations ?? []).map((l) => l.trim()).filter(Boolean);
    // Entries on the internship list are internships even when the title doesn't say so.
    const title = list.kind === "internship" && !/\b(intern|internship|co-?op)\b/i.test(e.title) ? `${e.title.trim()} Intern` : e.title.trim();
    const description = [
      `${title} at ${company}.`,
      locations.length ? `Locations: ${locations.join("; ")}.` : "",
      e.degrees?.length ? `Degrees: ${e.degrees.join(", ")}.` : "",
      e.terms?.length && !e.terms.includes("N/A") ? `Term: ${e.terms.join(", ")}.` : "",
      sponsorshipSentence(e.sponsorship),
      `From the public ${list.kind === "internship" ? "internship" : "new-grad"} list by SimplifyJobs. Open the posting for the full description.`,
    ].filter(Boolean).join("\n");
    return {
      source: "simplify" as const,
      externalId: e.id,
      company,
      title,
      location: locations.join(" · "),
      remote: locations.some((l) => /remote/i.test(l)),
      url: e.url,
      description,
      postedAt: e.date_posted ? new Date(e.date_posted * 1000) : null,
    };
  });
}

// "https://job-boards.greenhouse.io/torcrobotics/jobs/849" -> greenhouse "torcrobotics", job "849"
export function atsFromUrl(raw: string): { ats: "greenhouse" | "lever" | "ashby" | "workday"; board: string; jobId: string | null } | null {
  const wd = workdayFromUrl(raw);
  if (wd) return { ats: "workday", ...wd };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split("/").filter(Boolean);
  // US Greenhouse boards only (job-boards.eu.greenhouse.io uses a different API region)
  if (/^(boards|job-boards)\.greenhouse\.io$/.test(host)) {
    if (parts[0] === "embed") {
      const board = u.searchParams.get("for");
      return board ? { ats: "greenhouse", board: board.toLowerCase(), jobId: u.searchParams.get("token") } : null;
    }
    return parts[0] ? { ats: "greenhouse", board: parts[0].toLowerCase(), jobId: parts[1] === "jobs" ? parts[2] ?? null : null } : null;
  }
  if (host === "jobs.lever.co" && parts[0]) return { ats: "lever", board: parts[0].toLowerCase(), jobId: parts[1] ?? null };
  if (host === "jobs.ashbyhq.com" && parts[0]) return { ats: "ashby", board: decodeURIComponent(parts[0]).toLowerCase(), jobId: parts[1] ?? null };
  return null;
}

// Companies on Greenhouse/Lever/Ashby that posted on the lists, newest first, not already in our list.
// Workday sites are slower to read (one call per job for details), so they have their own, smaller cap.
export function discoverBoards(entries: SimplifyEntry[], known: Company[], max = 120, workdayMax = 60): Company[] {
  const have = new Set(known.map((c) => `${c.ats}:${c.board.toLowerCase()}`));
  const found = new Map<string, Company & { latest: number }>();
  for (const e of entries) {
    const a = atsFromUrl(e.url);
    if (!a) continue;
    const key = `${a.ats}:${a.board}`;
    if (have.has(key)) continue;
    const latest = e.date_posted ?? 0;
    const prev = found.get(key);
    if (!prev || latest > prev.latest) found.set(key, { name: e.company_name.trim(), ats: a.ats, board: a.board, discovered: true, latest });
  }
  const newest = [...found.values()].sort((x, y) => y.latest - x.latest);
  return [
    ...newest.filter((c) => c.ats !== "workday").slice(0, max),
    ...newest.filter((c) => c.ats === "workday").slice(0, workdayMax),
  ].map(({ latest: _l, ...c }) => c);
}

// Reads a list as it downloads and keeps only the entries `keep` accepts.
// The files are big (12-14 MB, ~18,000 entries each, mostly closed or old), and parsing a whole file
// at once costs ~150 MB of memory, enough to crash a small 512 MB server. Streaming keeps it to a few MB.
export async function fetchList(list: ListSource, fetchFn: typeof fetch = fetch, keep: (e: SimplifyEntry) => boolean = () => true): Promise<SimplifyEntry[]> {
  const res = await fetchFn(list.url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok || !res.body) throw new Error(`${list.name}: HTTP ${res.status}`);
  const kept: SimplifyEntry[] = [];
  const parser = new ArrayStream((raw) => {
    const e = JSON.parse(raw) as SimplifyEntry;
    if (keep(e)) kept.push(e);
  });
  const decoder = new TextDecoder();
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) parser.push(decoder.decode(chunk, { stream: true }));
  parser.push(decoder.decode());
  if (!parser.sawArray) throw new Error(`${list.name}: unexpected format`);
  return kept;
}

// Splits a JSON array of objects into its objects' text, one at a time, while it streams in.
// Tracks {} depth and skips braces inside strings (with \" escapes).
export class ArrayStream {
  sawArray = false;
  private depth = 0;
  private inString = false;
  private escaped = false;
  private current: string[] = [];
  constructor(private onObject: (json: string) => void) {}

  push(text: string) {
    let start = this.depth > 0 ? 0 : -1;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (c === "\\") this.escaped = true;
        else if (c === '"') this.inString = false;
        continue;
      }
      if (c === "[" && this.depth === 0) this.sawArray = true;
      else if (c === '"') this.inString = this.depth > 0;
      else if (c === "{") {
        if (this.depth === 0) start = i;
        this.depth++;
      } else if (c === "}" && this.depth > 0) {
        this.depth--;
        if (this.depth === 0) {
          this.current.push(text.slice(start, i + 1));
          this.onObject(this.current.join(""));
          this.current = [];
          start = -1;
        }
      }
    }
    if (this.depth > 0 && start >= 0) this.current.push(text.slice(start));
  }
}
