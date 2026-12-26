import type { MatchesResponse } from "./types";

// Calls our Express API. "/api/..." is forwarded to port 4000 by Vite (see vite.config.ts).
export async function fetchMatches(refresh = false): Promise<MatchesResponse> {
  const res = await fetch(`/api/matches${refresh ? "?refresh=1" : ""}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Server returned ${res.status}`);
  }
  return res.json();
}
