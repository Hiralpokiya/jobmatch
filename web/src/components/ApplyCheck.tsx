// "Did you apply?" pop-up. Shown when you come back to JobMatch after clicking Apply.
// Yes  -> the job is saved to the tracker as "applied".
// No   -> nothing is saved; the job stays in your matches list.
import { useEffect, useRef } from "react";
import type { Match } from "../types";

interface Props {
  match: Match;
  onYes: () => void;
  onNo: () => void;
  next?: { match: Match; left: number }; // apply queue: the job that opens after you answer
  onStop?: () => void;                    // apply queue: answer, but don't open the next one
}

export function ApplyCheck({ match, onYes, onNo, next, onStop }: Props) {
  const ref = useRef<HTMLDialogElement>(null);

  // <dialog>.showModal() is the browser's built-in pop-up: it dims the page,
  // traps keyboard focus inside, and closes on Escape (which we treat as "No").
  useEffect(() => {
    ref.current?.showModal();
  }, []);

  return (
    <dialog ref={ref} className="modal" aria-labelledby="apply-check-title" onCancel={onNo}>
      <h2 id="apply-check-title">Did you apply?</h2>
      <p>
        <strong>{match.title}</strong>
        <br />
        <span className="muted">{match.company}</span>
      </p>
      {next && (
        <p className="muted small">
          Next: <strong>{next.match.title}</strong> at {next.match.company}
          {next.left > 1 ? ` (then ${next.left - 1} more)` : ""}. It opens when you answer.
        </p>
      )}
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={onYes} autoFocus>Yes, I applied</button>
        <button type="button" className="btn" onClick={onNo}>{next ? "Skip this one" : "Not yet"}</button>
      </div>
      {next && onStop && (
        <button type="button" className="chip-reset" onClick={onStop}>Not yet, and stop the queue</button>
      )}
    </dialog>
  );
}
