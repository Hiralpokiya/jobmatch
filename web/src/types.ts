// Same shape the Express server sends from GET /api/matches.
export interface Match {
  id: string;
  company: string;
  title: string;
  location: string;
  remote: boolean;
  url: string;
  postedAt: string | null;
  reasons: string[];
  score?: number;
}

export interface MatchesResponse {
  funnel: { collected: number; passedLevelAndVisa: number; eligible: number };
  companies: number;
  matches: Match[];
  errors: string[];
  scored: boolean;
  updatedAt: string;
}
