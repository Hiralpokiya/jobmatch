// The apply queue's rules, kept apart from Chrome so they can be tested with plain Node.
// State: { app, queue: [job], current: { tabId, job, index, total, filledUrls: [] } | null }
(function (root) {
  const APPS = {
    "https://jobmatch-uw55.onrender.com": "https://jobmatch-uw55.onrender.com/api",
    "http://localhost:5173": "http://127.0.0.1:4000/api",
  };
  const MAX_JOBS = 25;

  // Jobs sent by the JobMatch page: only web addresses, only the fields we use, at most 25.
  function cleanJobs(jobs) {
    if (!Array.isArray(jobs)) return [];
    const out = [];
    for (const j of jobs) {
      if (!j || typeof j.url !== "string") continue;
      let u;
      try { u = new URL(j.url); } catch { continue; }
      if (u.protocol !== "https:" && u.protocol !== "http:") continue;
      const text = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
      out.push({ id: text(j.id, 200), url: u.href, title: text(j.title, 300), company: text(j.company, 200) });
      if (out.length >= MAX_JOBS) break;
    }
    return out;
  }

  function start(app, jobs) {
    if (!APPS[app]) throw new Error("Unknown JobMatch site");
    const queue = cleanJobs(jobs);
    if (!queue.length) throw new Error("No jobs to open");
    return { app, queue, total: queue.length, done: 0, current: null };
  }

  // Takes the next job off the queue (the caller opens its tab and sets current.tabId).
  function next(state) {
    if (!state || !state.queue.length) return { state: state ? { ...state, current: null } : null, job: null };
    const [job, ...rest] = state.queue;
    const index = state.total - rest.length;
    return { state: { ...state, queue: rest, current: { tabId: null, job, index, total: state.total, filledUrls: [] } }, job };
  }

  // Should this page load in the current tab be filled? Once per address, unless nothing was found last time.
  function shouldFill(state, tabId, url) {
    if (!state?.current || state.current.tabId !== tabId) return false;
    if (!/^https?:/.test(url || "")) return false;
    return !state.current.filledUrls.includes(stripHash(url));
  }
  function markFilled(state, url) {
    if (!state?.current) return state;
    return { ...state, current: { ...state.current, filledUrls: [...state.current.filledUrls, stripHash(url)] } };
  }
  const stripHash = (url) => url.split("#")[0];

  // "Software Engineer at Acme (2 of 5)"
  const label = (c) => `${c.job.title || "Job"}${c.job.company ? ` at ${c.job.company}` : ""}${c.total > 1 ? ` (${c.index} of ${c.total})` : ""}`;

  // Auto-apply only works on a company's own application form, on these systems. Other links
  // (Adzuna, LinkedIn, Workday, iCIMS...) open a job-board page, a login or a multi-step wizard.
  function autoApplicable(url) {
    let u;
    try { u = new URL(url); } catch { return false; }
    const host = u.hostname.toLowerCase();
    if (/^(boards|job-boards)\.greenhouse\.io$/.test(host)) return true;
    if (host === "jobs.lever.co" || host === "jobs.ashbyhq.com" || host === "apply.workable.com") return true;
    return u.searchParams.has("gh_jid"); // a Greenhouse form embedded on the company's own careers page
  }
  // "adzuna.com", "myworkdayjobs.com"... for the "Needs you" reason
  const siteOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "another site"; } };

  const api = { APPS, MAX_JOBS, cleanJobs, start, next, shouldFill, markFilled, label, autoApplicable, siteOf };
  if (typeof module !== "undefined") module.exports = api;
  else root.JobMatchQueue = api;
})(typeof self !== "undefined" ? self : globalThis);
