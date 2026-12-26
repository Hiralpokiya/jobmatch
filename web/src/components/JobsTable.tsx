// The list of eligible jobs. Clicking a row tells the parent which job is selected.
import type { Match } from "../types";

interface Props {
  matches: Match[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function JobsTable({ matches, selectedId, onSelect }: Props) {
  return (
    <div className="table-wrap">
      <table className="t">
        <thead>
          <tr>
            <th scope="col" style={{ width: "18%" }}>Company</th>
            <th scope="col" style={{ width: "40%" }}>Role</th>
            <th scope="col" style={{ width: "30%" }}>Why it's here</th>
            <th scope="col" style={{ width: "12%" }}>Match</th>
          </tr>
        </thead>
        <tbody>
          {matches.map((m) => (
            <tr
              key={m.id}
              className={m.id === selectedId ? "selected" : undefined}
              onClick={() => onSelect(m.id)}
            >
              <th scope="row">{m.company}</th>
              <td>
                <div className="role">{m.title}</div>
                <div className="loc">{m.location || (m.remote ? "Remote" : "Location not listed")}</div>
              </td>
              <td>
                <div className="tags">
                  {m.reasons.map((r) => (
                    <span key={r} className={r === "passes all rules" ? "tag neutral" : "tag"}>{r}</span>
                  ))}
                </div>
              </td>
              <td>
                {m.score !== undefined ? (
                  <strong style={{ color: "var(--accent)" }}>{m.score.toFixed(2)}</strong>
                ) : (
                  <span className="muted">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
