// The page. Loads matches from the API, shows them as cards, and opens a full page per job.
// The open job lives in the URL (/jobs/<id>), so the browser's Back button works.
import { useEffect, useState } from "react";
import { fetchMatches, saveApplication } from "./api";
import { DEFAULT_FILTERS, type FilterOptions, type FunnelView, type Match, type MatchesResponse } from "./types";
import { Sidebar, type Page } from "./components/Sidebar";
import { ApplicationsBoard } from "./components/ApplicationsBoard";
import { ApplyCheck } from "./components/ApplyCheck";
import { ResumesPage } from "./components/ResumesPage";
import { AllJobs } from "./components/AllJobs";
import { FunnelCards } from "./components/FunnelCards";
import { Filters } from "./components/Filters";
import { MatchTools } from "./components/MatchTools";
import { JobCard } from "./components/JobCard";
import { JobPage } from "./components/JobPage";
import { ApplyDialog } from "./components/ApplyDialog";
import { ProfilePage } from "./components/ProfilePage";
import type { AuthUser } from "./components/AuthGate";
import { AccountMenu } from "./components/AccountMenu";

// "/jobs/greenhouse%3A123" -> "greenhouse:123"
const jobIdFromUrl = () => {
  const m = window.location.pathname.match(/^\/jobs\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
};

// How the job list is ordered.
//   fit         = best fit first (the order the server sends)
//   strongNew   = Strong matches first, then Good, then Possible; newest first inside each group
//   newest      = newest first, whatever the match
// Jobs without a date go last; ties keep their best-fit order (sort is stable).
type Sort = "fit" | "strongNew" | "newest";
const FIT_RANK = { strong: 0, good: 1, possible: 2 } as const;

function sortJobs(matches: Match[], sort: Sort): Match[] {
  if (sort === "fit") return matches;
  const time = (m: Match) => (m.postedAt ? new Date(m.postedAt).getTime() : -Infinity);
  const rank = (m: Match) => (m.fit ? FIT_RANK[m.fit] : 3);
  return [...matches].sort((a, b) => (sort === "strongNew" ? rank(a) - rank(b) : 0) || time(b) - time(a));
}

// Shows at most 3 jobs per company; the rest fold into a "+N more from X" row after that company's 3rd job.
const PER_COMPANY = 3;
type ListItem = { kind: "job"; match: Match } | { kind: "more"; company: string; hidden: number };

function capPerCompany(matches: Match[], expanded: Set<string>): ListItem[] {
  const shown = new Map<string, number>();
  const hidden = new Map<string, number>();
  const items: ListItem[] = [];
  for (const m of matches) {
    const n = shown.get(m.company) ?? 0;
    if (n < PER_COMPANY || expanded.has(m.company)) {
      items.push({ kind: "job", match: m });
      shown.set(m.company, n + 1);
    } else {
      hidden.set(m.company, (hidden.get(m.company) ?? 0) + 1);
    }
  }
  // put each "more" row right after that company's last visible job
  for (const [company, count] of hidden) {
    let at = -1;
    items.forEach((it, i) => { if (it.kind === "job" && it.match.company === company) at = i; });
    items.splice(at + 1, 0, { kind: "more", company, hidden: count });
  }
  return items;
}

interface AppProps {
  user: AuthUser;
  onSignOut: () => Promise<void>;
}

export default function App({ user, onSignOut }: AppProps) {
  const [data, setData] = useState<MatchesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openJobId, setOpenJobId] = useState<string | null>(jobIdFromUrl);
  const [applyFor, setApplyFor] = useState<Match | null>(null); // the "Tailor first?" pop-up
  // The extension's "Edit profile" link opens /profile directly.
  const [page, setPage] = useState<Page>(() => (window.location.pathname === "/profile" ? "profile" : "matches"));
  const [view, setView] = useState<FunnelView>("shortlist"); // which funnel card's jobs to show
  const [filters, setFilters] = useState<FilterOptions>(DEFAULT_FILTERS); // level dropdown + pills
  const [sort, setSort] = useState<Sort>("strongNew");
  const [expanded, setExpanded] = useState<Set<string>>(new Set()); // companies showing all their jobs

  // Apply flow: "opened" = you clicked Apply and went to the posting; "asking" = the pop-up is showing.
  const [applyJob, setApplyJob] = useState<{ match: Match; step: "opened" | "asking" } | null>(null);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);

  function startApply(match: Match) {
    setApplyFor(null);
    // Open the posting in a new tab. If the browser blocked it, say so instead of silently doing nothing.
    const tab = window.open(match.url, "_blank");
    if (!tab) {
      setApplyMsg(`Your browser blocked the new tab. Allow pop-ups for this site, or open the posting here: ${match.url}`);
      return;
    }
    tab.opener = null; // the job site can't control this page
    setApplyMsg(null);
    setApplyJob({ match, step: "opened" });
  }

  // Open / close the job page, and keep the URL in step so Back and Forward work.
  function openJob(id: string | null) {
    setOpenJobId(id);
    window.history.pushState(null, "", id ? `/jobs/${encodeURIComponent(id)}` : "/");
  }
  useEffect(() => {
    const onPop = () => setOpenJobId(jobIdFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // Real app: fetch every job board again. Demo: fetch live jobs from /api/demo-live (see demo/demoApi.ts).
  async function runCollector() {
    if (import.meta.env.VITE_DEMO === "true") {
      setLoading(true);
      await new Promise((r) => setTimeout(r, 900));
    }
    await load(true);
  }

  async function saveJob(match: Match) {
    try {
      await saveApplication(match, "saved");
      setApplyMsg(`Saved "${match.title}" to Applications.`);
    } catch (err) {
      setApplyMsg((err as Error).message);
    }
  }

  // When you switch back to this tab, ask whether you applied.
  // "visibilitychange" fires whenever the tab is hidden or shown again.
  useEffect(() => {
    if (applyJob?.step !== "opened") return;
    function onBack() {
      if (document.visibilityState === "visible") {
        setApplyJob((current) => (current ? { ...current, step: "asking" } : null));
      }
    }
    document.addEventListener("visibilitychange", onBack);
    return () => document.removeEventListener("visibilitychange", onBack); // cleanup: stop listening
  }, [applyJob?.step]);

  // Changing a pill: remember it and reload with the new rules (jobs aren't downloaded again).
  function changeFilters(next: FilterOptions) {
    setFilters(next);
    load(false, next);
  }

  async function answerApplied(applied: boolean) {
    const match = applyJob?.match;
    setApplyJob(null);
    if (!match || !applied) return; // "Not yet": nothing saved, the job stays in your list
    try {
      await saveApplication(match, "applied");
      setApplyMsg("Added to Applications.");
    } catch (err) {
      setApplyMsg((err as Error).message);
    }
  }

  async function load(refresh = false, f: FilterOptions = filters) {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchMatches(refresh, f);
      setData(result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // Loads matches when the Matches page is shown and we don't have them yet
  // (first visit, or after you switched resumes on the Resumes page).
  useEffect(() => {
    if (page === "matches" && data === null) load();
  }, [page, data]);

  const openMatch = data?.matches.find((m) => m.id === openJobId) ?? null;

  return (
    <div className="layout">
      <Sidebar matchCount={data?.funnel.eligible ?? 0} companies={data?.companies ?? 0} page={page} onNavigate={(p) => { setPage(p); setOpenJobId(null); window.history.pushState(null, "", p === "profile" ? "/profile" : "/"); }} />
      <main className="main">
        <div className="topbar">
          <AccountMenu user={user} onSignOut={import.meta.env.VITE_DEMO === "true" ? undefined : onSignOut} />
        </div>
        {import.meta.env.VITE_DEMO === "true" && (
          <div className="demo-banner" role="note">
            <b>Live demo.</b> Real job postings, fetched live from company job boards (refreshed every 10 minutes), and a fictional resume. Upload your own on the Resumes page: it's read in your browser and never sent anywhere. Changes reset when you refresh, and AI features show sample results.
            <a href="https://github.com/Hiralpokiya/jobmatch" target="_blank" rel="noreferrer">See the code on GitHub ↗</a>
          </div>
        )}
        {page === "profile" ? (
          <>
            <header className="header">
              <div>
                <h1>Profile &amp; autofill</h1>
                <p>Your answers for job application forms. The JobMatch Autofill extension types them in; you review and submit.</p>
              </div>
            </header>
            <ProfilePage />
          </>
        ) : page === "resumes" ? (
          <>
            <header className="header">
              <div>
                <h1>Resumes</h1>
                <p>Keep one resume per kind of role. The one marked "Used for matching" is what jobs are scored against.</p>
              </div>
            </header>
            {/* When the active resume changes, the next Matches load re-scores (the server clears its cache). */}
            <ResumesPage onActiveChanged={() => setData(null)} />
          </>
        ) : page === "applications" ? (
          <>
            <header className="header">
              <div>
                <h1>Applications</h1>
                <p>Every job you're pursuing, from saved to offer. Move a card with its dropdown.</p>
              </div>
            </header>
            <ApplicationsBoard />
          </>
        ) : openJobId && openMatch ? (
          <JobPage match={openMatch} onBack={() => openJob(null)} onApply={setApplyFor} message={applyMsg} />
        ) : openJobId && data ? (
          <div className="state">
            This job isn't in today's list with your current filters. <button type="button" className="chip-reset" onClick={() => openJob(null)}>Back to matches</button>
          </div>
        ) : (
        <>
        <header className="header">
          <div>
            <h1>Today's matches</h1>
            <p>Entry-level software and data roles in the US. Every job shows why it made the list.</p>
            {data?.updatedAt && <p className="muted updated">Jobs updated {updatedLabel(data.updatedAt)}</p>}
          </div>
          <button type="button" className="btn btn-primary" onClick={runCollector} disabled={loading}>
            {loading ? "Collecting…" : "Run collector"}
          </button>
        </header>

        {error && <div className="error">Couldn't load matches: {error}. Is the server running on port 4000?</div>}
        {!data && loading && <div className="state">Collecting jobs from company job boards… this takes a few seconds.</div>}

        {data && (
          <>
            <FunnelCards funnel={data.funnel} companies={data.companies} searches={data.searches} view={view} onView={setView} />
            <Filters filters={filters} countryCounts={data.countryCounts ?? []} roleCounts={data.roleCounts ?? []} onChange={changeFilters} disabled={loading} />
            {view === "shortlist" ? (
              <>
                <MatchTools onManageResumes={() => setPage("resumes")} />
                {applyMsg && <div className="result ok" role="status">{applyMsg}</div>}
                <div className="list-bar">
                  <p className="muted list-count">{data.matches.length.toLocaleString()} jobs</p>
                  <div className="segmented" role="radiogroup" aria-label="Sort jobs">
                    {([["strongNew", "Strong & newest"], ["fit", "Best fit"], ["newest", "Newest"]] as const).map(([key, label]) => (
                      <button key={key} type="button" role="radio" aria-checked={sort === key} className={sort === key ? "on" : ""} onClick={() => setSort(key)}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="job-list">
                  {capPerCompany(sortJobs(data.matches, sort), expanded).map((item) =>
                    item.kind === "job" ? (
                      <JobCard key={item.match.id} match={item.match} onOpen={openJob} onApply={setApplyFor} onSave={saveJob} />
                    ) : (
                      <button
                        key={`more-${item.company}`}
                        type="button"
                        className="more-row"
                        onClick={() => setExpanded((e) => new Set(e).add(item.company))}
                      >
                        + {item.hidden} more {item.hidden === 1 ? "job" : "jobs"} from {item.company}
                      </button>
                    ),
                  )}
                  {expanded.size > 0 && (
                    <button type="button" className="chip-reset more-reset" onClick={() => setExpanded(new Set())}>
                      Show 3 per company again
                    </button>
                  )}
                  {data.matches.length === 0 && <div className="state">No jobs match these filters. Try another level or country.</div>}
                </div>
              </>
            ) : (
              <AllJobs stage={view} filters={filters} />
            )}
            {data.errors.length > 0 && (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>Skipped: {data.errors.join("; ")}</p>
            )}
          </>
        )}
        </>
        )}
      </main>
      {applyFor && <ApplyDialog match={applyFor} onClose={() => setApplyFor(null)} onGo={startApply} />}
      {applyJob?.step === "asking" && (
        <ApplyCheck match={applyJob.match} onYes={() => answerApplied(true)} onNo={() => answerApplied(false)} />
      )}
    </div>
  );
}

// "just now", "4 min ago", "3 hours ago", or a date, for when the job list was collected.
function updatedLabel(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} hours ago`;
  return `on ${new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}
