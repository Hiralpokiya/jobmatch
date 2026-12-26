// "Did you apply?" pop-up. Shown when you come back to JobMatch after clicking Apply.
// Yes  -> the job is saved to the tracker as "applied".
// No   -> nothing is saved; the job stays in your matches list.
import { useEffect, useRef } from "react";
import type { Match } from "../types";

interface Props {
  match: Match;
  onYes: () => void;
  onNo: () => void;
}

export function ApplyCheck({ match, onYes, onNo }: Props) {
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
      <div className="actions">
        <button type="button" className="btn btn-primary" onClick={onYes} autoFocus>Yes, I applied</button>
        <button type="button" className="btn" onClick={onNo}>Not yet</button>
      </div>
    </dialog>
  );
}
