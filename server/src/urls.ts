// Matches the page you're on (often the application form) to a collected job.
// The same job has several addresses: the posting, its "/apply" page, tracking parameters, etc.

// "https://jobs.lever.co/acme/123/apply?lever-source=x" -> "jobs.lever.co/acme/123"
export function jobUrlKey(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const path = url.pathname
    .replace(/\/(apply|application|applications|job-application)\/?$/i, "") // Lever "/apply", Ashby "/application"
    .replace(/\/+$/, "");
  return `${url.hostname.replace(/^www\./, "")}${path}`.toLowerCase();
}

// Greenhouse jobs embedded on a company's own site carry the id: "acme.com/careers?gh_jid=12345"
export function greenhouseId(raw: string): string | null {
  try {
    return new URL(raw).searchParams.get("gh_jid");
  } catch {
    return null;
  }
}

// Guesses the company's board name from a job-board address, for pages JobMatch hasn't collected.
export function boardFromUrl(raw: string): string | null {
  try {
    const u = new URL(raw);
    const first = u.pathname.split("/").filter(Boolean)[0] ?? "";
    if (/(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com|smartrecruiters\.com)$/.test(u.hostname) && first && first !== "embed") return first;
    if (u.hostname === "apply.workable.com" && first && first !== "j") return first;
    return null;
  } catch {
    return null;
  }
}
