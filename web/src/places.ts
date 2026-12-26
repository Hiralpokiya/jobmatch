import type { Match } from "./types";

// "New York, NY", "New York, NY +2 more", "Remote", or "Location not listed".
export function placeLabel(m: Match): string {
  if (m.locations.length === 0) return m.remote ? "Remote" : "Location not listed";
  const extra = m.locations.length - 1;
  return extra > 0 ? `${m.locations[0]} +${extra} more` : m.locations[0];
}
