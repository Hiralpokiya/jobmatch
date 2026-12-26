// The page. Loads matches from the API once, keeps track of the selected job,
// and passes data down to the components.
import { useEffect, useState } from "react";
import { fetchMatches } from "./api";
import type { MatchesResponse } from "./types";
import { Sidebar } from "./components/Sidebar";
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

  async function load(refresh = false) {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchMatches(refresh);
      setData(result);
      setSelectedId((current) => current ?? result.matches[0]?.id ?? null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  // Runs once, when the page first appears.
  useEffect(() => {
    load();
  }, []);

  const selected = data?.matches.find((m) => m.id === selectedId) ?? null;
  const sorted = [...(data?.matches ?? [])].sort((a, b) => {
  const aEarly = a.reasons.includes("early-career title") ? 0 : 1;
  const bEarly = b.reasons.includes("early-career title") ? 0 : 1;
  return aEarly - bEarly;
});

  return (
    <div className="layout">
      <Sidebar matchCount={data?.funnel.eligible ?? 0} companies={data?.companies ?? 0} />
      <main className="main">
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
            <FunnelCards funnel={data.funnel} companies={data.companies} />
            <Filters />
           <MatchTools onResumeUploaded={() => load(true)} />
            <div className="content">
            
              <JobsTable matches={data.matches} selectedId={selectedId} onSelect={setSelectedId} />
              <JobDetail match={selected} />
            </div>
            {data.errors.length > 0 && (
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>Skipped: {data.errors.join("; ")}</p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
