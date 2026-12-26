import type { MatchesResponse, ResumeStatus, ScoreResult } from "./types";

// Calls our Express API. "/api/..." is forwarded to port 4000 by Vite (see vite.config.ts).
export async function fetchMatches(refresh = false): Promise<MatchesResponse> {
  const res = await fetch(`/api/matches${refresh ? "?refresh=1" : ""}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error ?? `Server returned ${res.status}`);
  }
  return res.json();
}

// Sends one pasted job to the server and gets back filters + match score.
export async function scoreJob(job: { title: string; description: string; location: string }): Promise<ScoreResult> {
  const res = await fetch("/api/score", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(job),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
  return body;
}

// Is a resume uploaded yet?
export async function fetchResumeStatus(): Promise<ResumeStatus> {
  const res = await fetch("/api/resume");
  return res.json();
}

// Uploads a resume file (PDF or .txt). The server extracts its text and saves it.
export async function uploadResume(file: File): Promise<{ characters: number; preview: string }> {
  const res = await fetch("/api/resume", {
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "X-Filename": file.name },
    body: file,
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
  return body;
}

// Removes the saved resume. Matches go back to unscored until a new one is uploaded.
export async function deleteResume(): Promise<void> {
  const res = await fetch("/api/resume", { method: "DELETE" });
  if (!res.ok) throw new Error(`Server returned ${res.status}`);
}
