// Every collected job (or only the ones that passed level/visa rules), with WHY each was kept or removed.
// The server sends 50 at a time; we ask for the next page when you click Next.
import { useEffect, useState } from "react";
import { fetchJobs } from "../api";
import type { FilterOptions, JobsPage, Stage } from "../types";

const STAGE_LABEL: Record<Stage, string> = {
  blocked: "Removed: level or visa",
  filtered: "Removed: role or location",
  shortlisted: "On your shortlist",
};

export function AllJobs({ stage, filters }: { stage: "all" | "passed"; filters: FilterOptions }) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(""); // what we actually asked the server for
  const [page, setPage] = useState(1);
  const [data, setData] = useState<JobsPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Wait until you stop typing for 300ms before searching ("debounce"), so we don't call the server on every key.
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(query);
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  // Start from page 1 when you switch between "all" and "passed".
  useEffect(() => setPage(1), [stage, filters]);

  useEffect(() => {
    let ignore = false; // if a newer request starts, ignore this one's answer
    setLoading(true);
    fetchJobs(stage, search, page, filters)
      .then((d) => { if (!ignore) { setData(d); setError(null); } })
      .catch((err) => { if (!ignore) setError((err as Error).message); })
      .finally(() => { if (!ignore) setLoading(false); });
    return () => { ignore = true; };
  }, [stage, search, page, filters]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <section className="all-jobs" aria-label={stage === "all" ? "All collected jobs" : "Jobs that passed level and visa rules"}>
      <div className="all-jobs-bar">
        <div>
          <h2>{stage === "all" ? "All collected jobs" : "Passed level and visa rules"}</h2>
          {data && (
            <p className="muted">
              {stage === "all" && <>{data.counts.blocked.toLocaleString()} removed for level or visa · </>}
              {data.counts.filtered.toLocaleString()} removed for role or location · {data.counts.shortlisted.toLocaleString()} on your shortlist
            </p>
          )}
        </div>
        <input
          type="search"
          className="search"
          placeholder="Search company, title, city or reason"
          aria-label="Search jobs"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {error && <div className="error">{error}</div>}

      <div className="table-wrap">
        <table className="t t-static">
          <thead>
            <tr>
              <th scope="col" style={{ width: "18%" }}>Company</th>
              <th scope="col" style={{ width: "38%" }}>Role</th>
              <th scope="col" style={{ width: "20%" }}>Result</th>
              <th scope="col" style={{ width: "24%" }}>Why</th>
            </tr>
          </thead>
          <tbody>
            {data?.jobs.map((j) => (
              <tr key={j.id}>
                <th scope="row">{j.company}</th>
                <td>
                  <a className="role" href={j.url} target="_blank" rel="noreferrer">{j.title}</a>
                  <div className="loc">{j.location || "Location not listed"}</div>
                </td>
                <td><span className={`stage stage-${j.stage}`}>{STAGE_LABEL[j.stage]}</span></td>
                <td>
                  <div className="tags">
                    {(j.reasons.length ? j.reasons : ["passes all rules"]).map((r) => <span key={r} className="tag neutral">{r}</span>)}
                  </div>
                </td>
              </tr>
            ))}
            {data && data.jobs.length === 0 && (
              <tr><td colSpan={4} className="state">No jobs match "{search}".</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {data && data.total > 0 && (
        <nav className="pager" aria-label="Pages">
          <button type="button" className="btn btn-small" onClick={() => setPage((p) => p - 1)} disabled={page <= 1 || loading}>← Previous</button>
          <span className="muted">
            Page {page} of {pages} · {data.total.toLocaleString()} jobs
          </span>
          <button type="button" className="btn btn-small" onClick={() => setPage((p) => p + 1)} disabled={page >= pages || loading}>Next →</button>
        </nav>
      )}
    </section>
  );
}
