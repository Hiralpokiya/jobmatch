// SmartRecruiters public posting API (no key needed)
//   list:    GET https://api.smartrecruiters.com/v1/companies/{company}/postings?limit=100&offset=0
//   details: GET https://api.smartrecruiters.com/v1/companies/{company}/postings/{id}
// The list has no description, so we fetch each posting's details (a few at a time).
import type { Fetcher, Job } from "../models.js";
import { htmlToReadableText } from "../text.js";
import { mapLimit } from "../limit.js";
import { roleOf } from "../roles.js";

interface SRLocation {
  city?: string;
  region?: string;
  country?: string;      // ISO code, e.g. "us"
  remote?: boolean;
  fullLocation?: string;
}
interface SRPosting {
  id: string;
  name: string;          // the job title
  releasedDate?: string;
  location?: SRLocation;
}
interface SRList {
  totalFound: number;
  content: SRPosting[];
}
interface SRDetails extends SRPosting {
  postingUrl?: string;
  jobAd?: { sections?: Record<string, { title?: string; text?: string } | undefined> };
}

const API = "https://api.smartrecruiters.com/v1/companies";
const PAGE = 100;
const MAX_POSTINGS = 500;  // big companies have thousands; this keeps a run fast and polite
const PARALLEL = 10;       // detail requests at the same time
// Descriptions are fetched one request per posting, so only for roles JobMatch can show you by default-ish.
// Sales, HR, finance etc. keep an empty description (they're filtered out unless you pick those roles).
const DETAIL_ROLES = new Set(["Software Engineering", "Data Engineering & Analytics", "Data Science & ML", "Design (UX/UI)", "Product Management", "Security", "IT Operations"]);

// "us" -> "United States", so the country filter understands it.
const regionName = new Intl.DisplayNames(["en"], { type: "region" });
function countryName(code?: string): string {
  if (!code) return "";
  try {
    return regionName.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export function locationText(loc?: SRLocation): string {
  if (!loc) return "";
  const parts = loc.fullLocation ? [loc.fullLocation] : [loc.city, loc.region].filter(Boolean);
  const country = countryName(loc.country);
  if (country && !parts.join(" ").includes(country)) parts.push(country);
  return parts.join(", ");
}

// Job ad sections in reading order, each with its title.
export function descriptionText(details: SRDetails): string {
  const sections = details.jobAd?.sections ?? {};
  return ["companyDescription", "jobDescription", "qualifications", "additionalInformation"]
    .map((key) => sections[key])
    .filter((s): s is { title?: string; text?: string } => !!s?.text)
    .map((s) => `${s.title ?? ""}\n${htmlToReadableText(s.text)}`.trim())
    .join("\n\n");
}

export function normalize(company: string, board: string, posting: SRPosting, details: SRDetails | null): Job {
  return {
    source: "smartrecruiters",
    externalId: posting.id,
    company,
    title: posting.name.trim(),
    location: locationText(posting.location),
    remote: !!posting.location?.remote,
    url: details?.postingUrl ?? `https://jobs.smartrecruiters.com/${board}/${posting.id}`,
    description: details ? descriptionText(details) : "",
    postedAt: posting.releasedDate ? new Date(posting.releasedDate) : null,
  };
}

export const fetchJobs: Fetcher = async (board, company, fetchFn = fetch) => {
  const postings: SRPosting[] = [];
  for (let offset = 0; offset < MAX_POSTINGS; offset += PAGE) {
    const res = await fetchFn(`${API}/${board}/postings?limit=${PAGE}&offset=${offset}`);
    if (!res.ok) throw new Error(`SmartRecruiters ${board}: HTTP ${res.status}`);
    const page = (await res.json()) as SRList;
    postings.push(...page.content);
    if (page.content.length < PAGE || postings.length >= page.totalFound) break;
  }
  return mapLimit(postings.slice(0, MAX_POSTINGS), PARALLEL, async (p) => {
    if (!DETAIL_ROLES.has(roleOf(p.name))) return normalize(company, board, p, null);
    // A failed detail request keeps the job (with no description) instead of dropping it.
    const res = await fetchFn(`${API}/${board}/postings/${p.id}`).catch(() => null);
    const details = res?.ok ? ((await res.json()) as SRDetails) : null;
    return normalize(company, board, p, details);
  });
};
