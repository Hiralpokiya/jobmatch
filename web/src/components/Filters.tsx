// The active filter rules, shown as chips. They mirror server/src/filters.ts.
const FILTERS = ["Entry-level, 2 years max", "No senior or intern titles", "US or remote", "No clearance or citizenship", "Software and data roles"];

export function Filters() {
  return (
    <div className="chips" aria-label="Active filters">
      {FILTERS.map((f) => (
        <span key={f} className="chip">{f}</span>
      ))}
    </div>
  );
}
