// Shows a match as a label with dots: "●●● Strong match".
import type { Fit } from "../types";

const LABELS: Record<Fit, { text: string; dots: number }> = {
  strong: { text: "Strong match", dots: 3 },
  good: { text: "Good match", dots: 2 },
  possible: { text: "Possible match", dots: 1 },
};

export function FitBadge({ fit }: { fit?: Fit | null }) {
  if (!fit) return <span className="muted">—</span>;
  const { text, dots } = LABELS[fit];
  return (
    <span className={`fit fit-${fit}`} title="Compared with today's other matches">
      <span aria-hidden="true" className="fit-dots">
        {[1, 2, 3].map((d) => (
          <span key={d} className={d <= dots ? "dot on" : "dot"} />
        ))}
      </span>
      {text}
    </span>
  );
}
