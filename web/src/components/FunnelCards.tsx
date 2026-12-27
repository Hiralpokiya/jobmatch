// The three numbers at the top: collected -> passed level/visa rules -> shortlist.
// Each card is a button: click it to see the jobs behind that number.
import type { FunnelView, MatchesResponse } from "../types";

interface Props extends Pick<MatchesResponse, "funnel" | "companies" | "searches"> {
  view: FunnelView;
  onView: (view: FunnelView) => void;
}

export function FunnelCards({ funnel, companies, searches, view, onView }: Props) {
  const card = (key: FunnelView, label: string, value: number, sub: string) => (
    <button
      type="button"
      className={`card card-button${view === key ? " highlight" : ""}`}
      aria-pressed={view === key}
      onClick={() => onView(key)}
    >
      <span className="label">{label}</span>
      <span className="value">{value.toLocaleString()}</span>
      <span className="sub">{sub}</span>
      <span className="card-link">{view === key ? "Showing these jobs" : "View jobs →"}</span>
    </button>
  );
  return (
    <section className="funnel" aria-label="Funnel">
      {card("all", "Jobs collected", funnel.collected, `from ${companies} company job boards${searches ? ` + ${searches} Adzuna searches` : ""}`)}
      {card("passed", "Passed level and visa rules", funnel.passedLevelAndVisa, 'no senior titles, clearance or "no sponsorship"')}
      {card("shortlist", "US software and data roles", funnel.eligible, "your shortlist for today")}
    </section>
  );
}
