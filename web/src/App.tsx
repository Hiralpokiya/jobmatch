// The page. Loads matches from the API once, keeps track of the selected job,
// and passes data down to the components.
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
import { JobsTable } from "./components/JobsTable";
import { JobDetail } from "./components/JobDetail";
import { MatchTools } from "./components/MatchTools";

export default function App() {
  const [data, setData] = useState<MatchesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState<Page>("matches");
  const [view, setView] = useState<FunnelView>("shortlist"); // which funnel card's jobs to show
  const [filters, setFilters] = useState<FilterOptions>(DEFAULT_FILTERS); // level dropdown + pills

  // Apply flow: "opened" = you clicked Apply and went to the posting; "asking" = the pop-up is showing.
  const [applyJob, setApplyJob] = useState<{ match: Match; step: "opened" | "asking" } | null>(null);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);

  function startApply(match: Match) {
    window.open(match.url, "_blank", "noreferrer");
    setApplyMsg(null);
    setApplyJob({ match, step: "opened" });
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
      // keep the selected job if it's still in the list, otherwise pick the first
      setSelectedId((current) => (result.matches.some((m) => m.id === current) ? current : result.matches[0]?.id ?? null));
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

  const selected = data?.matches.find((m) => m.id === selectedId) ?? null;

  return (
    <div className="layout">
      <Sidebar matchCount={data?.funnel.eligible ?? 0} companies={data?.companies ?? 0} page={page} onNavigate={setPage} />
      <main className="main">
        {page === "resumes" ? (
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
            <FunnelCards funnel={data.funnel} companies={data.companies} view={view} onView={setView} />
            <Filters filters={filters} countryCounts={data.countryCounts ?? []} roleCounts={data.roleCounts ?? []} onChange={changeFilters} disabled={loading} />
            {view === "shortlist" ? (
              <>
           <MatchTools onManageResumes={() => setPage("resumes")} />
            <div className="content">
            
              <JobsTable matches={data.matches} selectedId={selectedId} onSelect={(id) => { setSelectedId(id); setApplyMsg(null); }} />
              <JobDetail match={selected} onApply={startApply} message={applyMsg} />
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
      {applyJob?.step === "asking" && (
        <ApplyCheck match={applyJob.match} onYes={() => answerApplied(true)} onNo={() => answerApplied(false)} />
      )}
    </div>
  );
}
