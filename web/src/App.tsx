// The page. Loads matches from the API, shows them as cards, and opens a full page per job.
// The open job lives in the URL (/jobs/<id>), so the browser's Back button works.
import { useEffect, useRef, useState } from "react";
import { fetchMatches, fetchSettings, markOnboarded, saveApplication, saveSettings } from "./api";
import { DEFAULT_FILTERS, type FilterOptions, type Match, type MatchesResponse, type Sort } from "./types";
import { Sidebar, type Page } from "./components/Sidebar";
import { ApplicationsBoard } from "./components/ApplicationsBoard";
import { ApplyCheck } from "./components/ApplyCheck";
import { ResumesPage } from "./components/ResumesPage";
import { InterviewPage } from "./components/InterviewPage";
import { Pagination } from "./components/Pagination";
import { Filters } from "./components/Filters";
import { MatchTools } from "./components/MatchTools";
import { JobCard } from "./components/JobCard";
import { JobPage } from "./components/JobPage";
import { ApplyDialog } from "./components/ApplyDialog";
import { ProfilePage } from "./components/ProfilePage";
import { InboxPage } from "./components/InboxPage";
import { Onboarding } from "./components/Onboarding";
import { useInboxStatus } from "./useInboxStatus";
import { applyUrl, applyWithExtension, autoApplicable, autoStart, extensionInstalled, extensionStatus } from "./extension";
import { AutoApplyConfirm, AutoApplyPanel } from "./components/AutoApply";
import type { AuthUser } from "./components/AuthGate";

// "/jobs/greenhouse%3A123" -> "greenhouse:123"
const jobIdFromUrl = () => {
  const m = window.location.pathname.match(/^\/jobs\/(.+)$/);
  return m ? decodeURIComponent(m[1]) : null;
};

const PAGE_SIZE = 10; // jobs per page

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
  // Pages with their own address, so a refresh (or Google sending you back to /inbox) opens the right one.
  const PATHS: Partial<Record<Page, string>> = { profile: "/profile", inbox: "/inbox", interview: "/interview" };
  const [page, setPage] = useState<Page>(() => (Object.entries(PATHS).find(([, path]) => path === window.location.pathname)?.[0] as Page) ?? "matches");
  const [filters, setFilters] = useState<FilterOptions>(DEFAULT_FILTERS); // starts with every filter on "Any"
  const [sort, setSort] = useState<Sort>("strongNew");
  const [listPage, setListPage] = useState(1); // which page of 10 jobs
  // "Auto-apply ready only": show just the jobs auto-apply can fill and submit (remembered in this browser).
  const [autoOnly, setAutoOnly] = useState(() => { try { return localStorage.getItem("jobmatch.autoOnly") === "1"; } catch { return false; } });
  const [autoMsg, setAutoMsg] = useState<string | null>(null);
  // Your saved filters load first (they stay the same after signing out and back in).
  const [settingsReady, setSettingsReady] = useState(false);
  const inboxStatus = useInboxStatus(); // unread job emails, for the sidebar
  const [setupOpen, setSetupOpen] = useState(false); // new accounts: the 3-step setup first
  useEffect(() => {
    fetchSettings()
      .then((saved) => {
        if (saved.filters) setFilters({ ...DEFAULT_FILTERS, ...saved.filters });
        if (saved.sort) setSort(saved.sort);
        if (saved.onboarded === false && import.meta.env.VITE_DEMO !== "true") setSetupOpen(true);
      })
      .catch(() => {}) // no saved settings yet: start with every job
      .finally(() => setSettingsReady(true));
  }, []);
  const remember = (f: FilterOptions, s: Sort) => void saveSettings(f, s).catch(() => {});

  // Setup finished: open Jobs with the filters it set (null = skipped: keep every job).
  function setupDone(next: FilterOptions | null) {
    if (next) { setFilters(next); setSort("strongNew"); }
    setSetupOpen(false);
    setListPage(1);
    setData(null); // reload the list (and match scores, now that there may be a resume)
    setPage("matches");
    window.history.pushState(null, "", "/");
  }

  async function redoSetup() {
    await markOnboarded(false).catch(() => {});
    setSetupOpen(true);
  }

  // Apply flow: "opened" = you clicked Apply and went to the posting; "asking" = the pop-up is showing.
  const [applyJob, setApplyJob] = useState<{ match: Match; step: "opened" | "asking" } | null>(null);
  const [applyMsg, setApplyMsg] = useState<string | null>(null);
  const [prepId, setPrepId] = useState<number | null>(null); // interview prep opened from an Inbox email

  // The JobMatch extension: installed? "Fill applications JobMatch opens" on? Checked on load and
  // whenever you come back to this tab (you may have just switched it on in the side panel).
  const [ext, setExt] = useState<{ installed: boolean; autoFill: boolean; autoSubmit?: boolean }>({ installed: false, autoFill: false });
  useEffect(() => {
    const check = () => {
      if (!extensionInstalled()) return setExt({ installed: false, autoFill: false });
      extensionStatus().then((r) => setExt({ installed: true, autoFill: !!(r.ok && r.autoFill), autoSubmit: !!r.autoSubmit }));
    };
    check();
    const t = setTimeout(check, 1000); // the extension's script can arrive a moment after the page
    window.addEventListener("focus", check);
    return () => { clearTimeout(t); window.removeEventListener("focus", check); };
  }, []);

  // Quick Apply: no pop-ups. With the extension, it opens the application and fills it (resume tailored
  // for this job if you saved one, else your main resume); its bar saves it to Applications when you
  // submit. Without it, the application opens and we ask "Did you apply?" when you come back.
  async function quickApply(match: Match) {
    if (ext.autoFill) {
      setApplyMsg(null);
      const r = await applyWithExtension([match]);
      if (r.ok) {
        // Same as before: when you come back to this tab, "Did you apply?"
        setApplyJob({ match, step: "opened" });
        return;
      }
    }
    startApply({ ...match, url: applyUrl(match) });
  }

  // "Apply to N": the ticked jobs, kept across pages until you apply or clear them.
  const [selected, setSelected] = useState<Map<string, Match>>(new Map());
  const QUEUE_MAX = 25;
  function toggleSelected(m: Match) {
    setAutoMsg(null);
    setSelected((cur) => {
      const next = new Map(cur);
      if (next.has(m.id)) next.delete(m.id);
      else if (next.size < QUEUE_MAX) next.set(m.id, m);
      return next;
    });
  }
  // The rest of the queue: each answer to "Did you apply?" opens the next job.
  const [queue, setQueue] = useState<Match[]>([]);
  async function openQueued(match: Match, rest: Match[]): Promise<boolean> {
    const r = await applyWithExtension([match]);
    if (!r.ok) {
      setQueue([]);
      setApplyMsg(r.needsSetup ? "Turn on \"Fill applications JobMatch opens\" in the JobMatch extension (click its icon), then try again." : r.error ?? "Couldn't open the next job.");
      return false;
    }
    setQueue(rest);
    setApplyJob({ match, step: "opened" });
    return true;
  }
  // Guarded auto-apply: confirm first, then the extension works through the ticked jobs.
  const [autoConfirm, setAutoConfirm] = useState(false);
  const [autoRun, setAutoRun] = useState(0); // bumps to show the progress panel
  // The rules are confirmed once; after that Auto-apply starts right away with the same AI-answers choice.
  const [autoPrefs, setAutoPrefs] = useState<{ confirmed: boolean; allowAI: boolean }>(() => {
    try { return { confirmed: false, allowAI: false, ...JSON.parse(localStorage.getItem("jobmatch.autoApply") || "{}") }; } catch { return { confirmed: false, allowAI: false }; }
  });
  function saveAutoPrefs(p: { confirmed: boolean; allowAI: boolean }) {
    setAutoPrefs(p);
    try { localStorage.setItem("jobmatch.autoApply", JSON.stringify(p)); } catch { /* private mode: asks again next time */ }
  }
  function clickAuto() {
    const jobs = [...selected.values()];
    if (!jobs.some((m) => autoApplicable(applyUrl(m)))) {
      setAutoMsg(`${jobs.length === 1 ? "This job links" : "These jobs link"} to a job board or a site that needs a sign-in (Workday, Dice, Amazon…), not a form auto-apply can submit. Use "Apply to ${jobs.length}" instead: it opens ${jobs.length === 1 ? "it" : "them"} and fills the form for you. Tip: turn on "Auto-apply ready only".`);
      return;
    }
    if (autoPrefs.confirmed) void startAuto(autoPrefs.allowAI);
    else setAutoConfirm(true);
  }
  async function startAuto(allowAI: boolean) {
    setAutoConfirm(false);
    if (!autoPrefs.confirmed || autoPrefs.allowAI !== allowAI) saveAutoPrefs({ confirmed: true, allowAI });
    const r = await autoStart([...selected.values()], allowAI);
    if (!r.ok) {
      setApplyMsg(r.needsSetup ? "Turn on \"Fill applications JobMatch opens\" in the JobMatch extension (click its icon), then try again." : r.error ?? "Couldn't start.");
      return;
    }
    setSelected(new Map());
    setAutoRun((n) => n + 1);
  }

  async function applySelected() {
    const [first, ...rest] = [...selected.values()];
    if (!first) return;
    setApplyMsg(null);
    if (await openQueued(first, rest)) setSelected(new Map());
  }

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
    setListPage(1);
    await load(true, filters, 1);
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
  // Changing a filter or the order starts again at page 1.
  function changeFilters(next: FilterOptions) {
    setFilters(next);
    remember(next, sort);
    setListPage(1);
    load(false, next, 1);
  }

  function changeSort(next: Sort) {
    setSort(next);
    remember(filters, next);
    setListPage(1);
    load(false, filters, 1, next);
  }

  function goToPage(p: number) {
    setListPage(p);
    load(false, filters, p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function answerApplied(applied: boolean, keepGoing = true) {
    const match = applyJob?.match;
    setApplyJob(null);
    // Apply queue: open the next job right away (this click lets the new tab open).
    const [next, ...rest] = queue;
    if (next && keepGoing) void openQueued(next, rest);
    else setQueue([]);
    if (!match || !applied) return; // "Not yet": nothing saved, the job stays in your list
    try {
      await saveApplication(match, "applied");
      setApplyMsg("Added to Applications. It won't show in Jobs any more.");
      void refreshQuietly();
    } catch (err) {
      setApplyMsg((err as Error).message);
    }
  }

  async function load(refresh = false, f: FilterOptions = filters, p: number = listPage, s: Sort = sort, only: boolean = autoOnly) {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchMatches(refresh, f, p, s, PAGE_SIZE, only);
      setData(result);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // Reloads the current page of jobs without the spinner (e.g. after you applied somewhere).
  async function refreshQuietly() {
    try {
      setData(await fetchMatches(false, filters, listPage, sort, PAGE_SIZE, autoOnly));
    } catch {
      // keep what's shown
    }
  }
  // Coming back to this tab (maybe after applying with the extension): drop jobs you've applied to.
  useEffect(() => {
    if (page !== "matches") return;
    let last = Date.now();
    const onShow = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 15_000) return;
      last = Date.now();
      void refreshQuietly();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [page, filters, listPage, sort, autoOnly]);

  // While the server collects in the background, check back every 15 s (quietly, no spinner) and
  // swap in the new jobs once it's done.
  const collectingNow = !!data?.collecting;
  useEffect(() => {
    if (!collectingNow || page !== "matches") return;
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const next = await fetchMatches(false, filters, listPage, sort, PAGE_SIZE, autoOnly);
        if (!next.collecting) setData(next);
      } catch {
        // try again next time
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [collectingNow, page, filters, listPage, sort, autoOnly]);

  // Adzuna links are being followed to the company's own posting: check back a few times so the
  // "Auto-apply ready" tags appear without reloading.
  const pendingLinks = data?.pendingLinks ?? 0;
  const linkChecks = useRef(0);
  useEffect(() => {
    if (!pendingLinks || page !== "matches" || linkChecks.current >= 6) return;
    const timer = setTimeout(() => { linkChecks.current++; void refreshQuietly(); }, 8000);
    return () => clearTimeout(timer);
  }, [pendingLinks, data, page]);

  function toggleAutoOnly(on: boolean) {
    setAutoOnly(on);
    try { localStorage.setItem("jobmatch.autoOnly", on ? "1" : "0"); } catch { /* not remembered */ }
    setListPage(1);
    linkChecks.current = 0;
    void load(false, filters, 1, sort, on);
  }

  // Loads matches when the Matches page is shown and we don't have them yet
  // (first visit, or after you switched resumes on the Resumes page).
  useEffect(() => {
    if (page === "matches" && data === null && settingsReady) load();
  }, [page, data, settingsReady]);

  const openMatch = data?.matches.find((m) => m.id === openJobId) ?? null;

  if (setupOpen) return <Onboarding user={user} onDone={setupDone} />;

  return (
    <div className="layout">
      <Sidebar user={user} onSignOut={import.meta.env.VITE_DEMO === "true" ? undefined : onSignOut} unreadEmails={inboxStatus?.unread ?? 0} matchCount={data ? (data.total ?? data.funnel.eligible) : null} page={page} onNavigate={(p) => { setPage(p); setOpenJobId(null); window.history.pushState(null, "", PATHS[p] ?? "/"); }} />
      <main className="main">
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
            <ProfilePage onRedoSetup={import.meta.env.VITE_DEMO === "true" ? undefined : () => void redoSetup()} />
          </>
        ) : page === "interview" ? (
          <>
            <header className="header">
              <div>
                <h1>Interview</h1>
                <p>Practise any time: mock interviews for a job or role, skill drills with feedback, and prep sheets.</p>
              </div>
            </header>
            <InterviewPage />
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
        ) : page === "inbox" ? (
          <InboxPage
            latestId={inboxStatus?.latestId ?? null}
            lastSyncAt={inboxStatus?.lastSyncAt ?? null}
            onPrepare={(id) => { setPrepId(id); setPage("applications"); window.history.pushState(null, "", PATHS.applications ?? "/"); }}
          />
        ) : page === "applications" ? (
          <ApplicationsBoard key={prepId ?? "board"} prepId={prepId} onPrepClosed={() => setPrepId(null)} />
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
            <h1>Jobs</h1>
            {data?.updatedAt && <p className="muted updated">Jobs updated {updatedLabel(data.updatedAt)}</p>}
          </div>
          <button type="button" className="btn btn-primary" onClick={runCollector} disabled={loading || collectingNow}>
            {loading || collectingNow ? "Collecting…" : "Run collector"}
          </button>
        </header>
        {collectingNow && (
          <div className="collecting-note" role="status">
            Collecting new jobs in the background. This can take a few minutes. You can keep using the page; it updates by itself when it's done.
          </div>
        )}

        {error && <div className="error">Couldn't load matches: {error}. Is the server running on port 4000?</div>}
        {!data && loading && <div className="state">Collecting jobs from company job boards… this takes a few seconds.</div>}

        {data && (
          <>
            <Filters filters={filters} countryCounts={data.countryCounts ?? []} roleCounts={data.roleCounts ?? []} onChange={changeFilters} disabled={loading} />
            <MatchTools onManageResumes={() => setPage("resumes")} />
            {applyMsg && <div className="result ok" role="status">{applyMsg}</div>}
            {autoMsg && (
              <div className="result warn" role="status">
                {autoMsg} <button type="button" className="link" onClick={() => setAutoMsg(null)}>Dismiss</button>
              </div>
            )}
            <div className="list-bar">
              <p className="muted list-count">
                {(data.total ?? data.matches.length).toLocaleString()} {(data.total ?? data.matches.length) === 1 ? "job" : "jobs"}
                {data.pendingScores ? <span className="scoring-note"> · scoring {data.pendingScores.toLocaleString()} more in the background</span> : null}
                {pendingLinks ? <span className="scoring-note"> · finding company links for {pendingLinks}</span> : null}
              </p>
              <label className="auto-only" title="Only jobs that link to a company application form (Greenhouse, Lever, Ashby, Workable)">
                <input type="checkbox" checked={autoOnly} onChange={(e) => toggleAutoOnly(e.target.checked)} disabled={loading} />
                Auto-apply ready only
              </label>
              <div className="segmented" role="radiogroup" aria-label="Sort jobs">
                {([["strongNew", "Strong & newest"], ["fit", "Best fit"], ["newest", "Newest"]] as const).map(([key, label]) => (
                  <button key={key} type="button" role="radio" aria-checked={sort === key} className={sort === key ? "on" : ""} onClick={() => changeSort(key)} disabled={loading}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className={`job-list${loading ? " is-loading" : ""}`}>
              {data.matches.map((m) => (
                <JobCard key={m.id} match={m} onOpen={openJob} onApply={setApplyFor} onSave={saveJob} selected={selected.has(m.id)} onSelect={toggleSelected} />
              ))}
              {data.matches.length === 0 && <div className="state">{autoOnly ? "No auto-apply ready jobs with these filters. Turn off \"Auto-apply ready only\" or widen the filters." : "No jobs match these filters. Try clearing one."}</div>}
            </div>
            {selected.size > 0 && (
              <div className="queue-bar" role="region" aria-label="Apply queue">
                <div className="queue-text">
                  <b>{selected.size} selected</b>
                  <span className="muted">
                    {ext.autoFill
                      ? selected.size >= QUEUE_MAX ? ` · ${QUEUE_MAX} at a time` : " · opened one at a time, filled in for you"
                      : ext.installed
                        ? " · turn on \"Fill applications JobMatch opens\" in the JobMatch extension"
                        : " · needs the JobMatch Chrome extension"}
                  </span>
                </div>
                <button type="button" className="chip-reset" onClick={() => setSelected(new Map())}>Clear</button>
                <button type="button" className="btn" onClick={applySelected} disabled={!ext.autoFill}>
                  Apply to {selected.size}
                </button>
                {ext.autoSubmit && (
                  <button type="button" className="btn btn-primary" onClick={clickAuto} disabled={!ext.autoFill} title="Fills and submits the safe ones for you">
                    Auto-apply to {selected.size}
                  </button>
                )}
                {ext.autoSubmit && autoPrefs.confirmed && (
                  <label className="auto-ai-toggle" title="Let the AI answer open questions from your resume when auto-applying">
                    <input type="checkbox" checked={autoPrefs.allowAI} onChange={(e) => saveAutoPrefs({ ...autoPrefs, allowAI: e.target.checked })} />
                    AI answers
                  </label>
                )}
              </div>
            )}
            {!!data.hiddenApplied && (
              <p className="muted applied-hidden">
                {data.hiddenApplied} job{data.hiddenApplied === 1 ? "" : "s"} you applied to {data.hiddenApplied === 1 ? "is" : "are"} hidden. They're on the{" "}
                <button type="button" className="link-btn" onClick={() => { setPage("applications"); window.history.pushState(null, "", PATHS.applications ?? "/"); }}>Applications</button> page.
              </p>
            )}
            <Pagination page={data.page ?? 1} pageSize={data.pageSize ?? PAGE_SIZE} total={data.total ?? data.matches.length} onPage={goToPage} disabled={loading} />
            {data.errors.length > 0 && (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>Skipped: {data.errors.join("; ")}</p>
            )}
          </>
        )}
        </>
        )}
      </main>
      {autoConfirm && <AutoApplyConfirm jobs={[...selected.values()]} onStart={(ai) => void startAuto(ai)} onClose={() => setAutoConfirm(false)} />}
      {ext.autoSubmit && <AutoApplyPanel key={autoRun} onFinished={refreshQuietly} />}
      {applyFor && <ApplyDialog match={applyFor} onClose={() => setApplyFor(null)} onGo={(m) => { setApplyFor(null); void quickApply(m); }} />}
      {applyJob?.step === "asking" && (
        <ApplyCheck
          match={applyJob.match}
          onYes={() => answerApplied(true)}
          onNo={() => answerApplied(false)}
          next={queue[0] ? { match: queue[0], left: queue.length } : undefined}
          onStop={() => answerApplied(false, false)}
        />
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
