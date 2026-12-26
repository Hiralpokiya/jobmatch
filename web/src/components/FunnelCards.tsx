// The three numbers at the top: collected -> passed level/visa rules -> eligible.
import type { MatchesResponse } from "../types";

export function FunnelCards({ funnel, companies }: Pick<MatchesResponse, "funnel" | "companies">) {
  return (
    <section className="funnel" aria-label="Funnel">
      <div className="card">
        <span className="label">Jobs collected</span>
        <span className="value">{funnel.collected}</span>
        <span className="sub">from {companies} company job boards</span>
      </div>
      <div className="card">
        <span className="label">Passed level and visa rules</span>
        <span className="value">{funnel.passedLevelAndVisa}</span>
        <span className="sub">no senior titles, clearance or "no sponsorship"</span>
      </div>
      <div className="card highlight">
        <span className="label">US software and data roles</span>
        <span className="value">{funnel.eligible}</span>
        <span className="sub">your shortlist for today</span>
      </div>
    </section>
  );
}
