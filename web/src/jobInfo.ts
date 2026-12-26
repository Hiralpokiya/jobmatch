// Small helpers to describe a job in plain words.
import type { Match } from "./types";

export function timeAgo(iso: string | null): string | null {
  if (!iso) return null;
  const hours = Math.max(0, (Date.now() - new Date(iso).getTime()) / 3_600_000);
  if (hours < 1) return "Just posted";
  if (hours < 24) return `${Math.floor(hours)} ${Math.floor(hours) === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? "day" : "days"} ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months} ${months === 1 ? "month" : "months"} ago`;
  const years = Math.floor(months / 12);
  return `${years} ${years === 1 ? "year" : "years"} ago`;
}

// Postings older than 60 days are often "evergreen" (always open) or already filled.
export function isOld(iso: string | null): boolean {
  return !!iso && Date.now() - new Date(iso).getTime() > 60 * 86_400_000;
}

export const LEVEL_LABEL: Record<Match["level"], string> = {
  internship: "Internship", entry: "Entry level", mid: "Mid level", experienced: "Experienced",
};
export const WORK_LABEL: Record<Match["workType"], string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };

export const yearsLabel = (m: Match) => (m.minYears === null ? "Years not stated" : `${m.minYears}+ years exp`);

// A steady colour per company for its initial badge.
const COLORS = ["#2b59c3", "#0f766e", "#7c3aed", "#b45309", "#be123c", "#15803d", "#0369a1", "#9333ea"];
export function companyColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}
