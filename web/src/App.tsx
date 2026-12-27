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

// "/jobs/greenhouse%3A123" -> "greenhouse:123"
const jobIdFromUrl = () => {
  const m = window.location.pathname.match(/^\/jobs\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
};

export default function App() {
  const [data, setData] = useState<MatchesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [openJobId, setOpenJobId] = useState<string | null>(jobIdFromUrl);
  const [applyFor, setApplyFor] = useState<Match | null>(null); // the "Tailor first?" pop-up
  // The extension's "Edit profile" link opens /profile directly.
  const [page, setPage] = useState<Page>(() => (window.location.pathname === "/profile" ? "profile" : "matches"));
  const [view, setView] = useState<FunnelView>("shortlist"); // which funnel card's jobs to show
  const [filters, setFilters] = useState<FilterOptions>(DEFAULT_FILTERS); // level dropdown + pills

  // Apply flow: "opened" = you clicked Apply and went to the posting; "asking" = the pop-up is showing.
  const [applyJob, setApplyJob] = useState<{ match: Match; step: "opened" | "asking" } | null>(null);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);

  function startApply(match: Match) {
    setApplyFor(null);
    window.open(match.url, "_blank", "noreferrer");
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
          <JobPage match={openMatch} onBack={() => openJob(null)} onApply={setApplyFor} />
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
          </div>
          <button type="button" className="btn btn-primary" onClick={() => load(true)} disabled={loading}>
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
                <p className="muted list-count">{data.matches.length.toLocaleString()} jobs · best fit first</p>
                <div className="job-list">
                  {data.matches.map((m) => (
                    <JobCard key={m.id} match={m} onOpen={openJob} onApply={setApplyFor} onSave={saveJob} />
                  ))}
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
