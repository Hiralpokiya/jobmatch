// The list of eligible jobs. Clicking a row tells the parent which job is selected.
import { placeLabel } from "../places";
import type { Match } from "../types";
import { FitBadge } from "./FitBadge";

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
            <th scope="col" style={{ width: "36%" }}>Role</th>
            <th scope="col" style={{ width: "28%" }}>Why it's here</th>
            <th scope="col" style={{ width: "18%" }}>Match</th>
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
                <div className="loc" title={m.locations.join(" · ")}>{placeLabel(m)}</div>
              </td>
              <td>
                <div className="tags">
                  {m.reasons.map((r) => (
                    <span key={r} className={r === "passes all rules" ? "tag neutral" : "tag"}>{r}</span>
                  ))}
                </div>
              </td>
              <td>
                <FitBadge fit={m.fit} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
