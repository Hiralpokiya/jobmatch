// How well a job matches the resume, compared with today's other matches.
export type Fit = "strong" | "good" | "possible";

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
  fit?: Fit;
}

export interface MatchesResponse {
  funnel: { collected: number; passedLevelAndVisa: number; eligible: number };
  companies: number;
  matches: Match[];
  errors: string[];
  scored: boolean;
  updatedAt: string;
}

// Result of POST /api/score for one pasted job.
export interface ScoreResult {
  eligible: boolean;
  reasons: string[];
  minYears: number | null;
  score: number | null;
  fit?: Fit | null;
}

// GET /api/resume
export interface ResumeStatus {
  hasResume: boolean;
  filename: string | null;
  characters: number;
  uploadedAt: string | null;
}
