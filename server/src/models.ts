// Every job source is converted ("normalized") into this one shape.
// The rest of the app only ever sees a Job, never Greenhouse/Lever/Ashby JSON.
export interface Job {
  source: "greenhouse" | "lever" | "ashby" | "smartrecruiters" | "workable" | "adzuna" | "simplify" | "workday";
  externalId: string;
  company: string;
  title: string;
  location: string;
  remote: boolean;
  url: string;
  description: string; // plain text, HTML removed
  postedAt: Date | null;
}

// Each adapter fetches one company's board and returns Jobs.
// `want` (optional): decide from title + date before details are downloaded. Sources that can list
// jobs without descriptions (Greenhouse, Workday) use it to fetch descriptions only for the jobs kept.
export type Want = (job: { title: string; postedAt: Date | null }) => boolean;
// `known` (optional): jobs from the last collection. A job seen before reuses its description instead of
// downloading it again, so only NEW jobs cost a request.
export type Known = (source: Job["source"], externalId: string) => Job | undefined;
export type Fetcher = (board: string, company: string, fetchFn?: typeof fetch, want?: Want, known?: Known) => Promise<Job[]>;
