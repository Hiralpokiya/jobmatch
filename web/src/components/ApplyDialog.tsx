// Clicking Apply: first offer to tailor the resume, then open the real application.
//   ask    -> "Tailor your resume first?"  (and which city, if the job is in several)
//   tailor -> the tailoring pop-up, with "Continue to apply"
// Opening the application hands over to App, which asks "Did you apply?" when you come back.
import { useEffect, useRef, useState } from "react";
import type { Match } from "../types";
import { TailorDialog } from "./TailorDialog";

interface Props {
  match: Match;
  onClose: () => void;
  onGo: (match: Match) => void; // open the posting (with the chosen city's link)
}

export function ApplyDialog({ match, onClose, onGo }: Props) {
  const [step, setStep] = useState<"ask" | "tailor">("ask");
  const [postingIndex, setPostingIndex] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (step === "ask") ref.current?.showModal();
  }, [step]);

  const go = () => {
    const p = match.postings[postingIndex] ?? match.postings[0];
    // The chosen city's posting (also as the only posting, so it's the one that opens).
    onGo({ ...match, url: p?.url ?? match.url, location: p?.location ?? match.location, postings: p ? [p] : match.postings });
  };

  if (step === "tailor") return <TailorDialog target={match} onClose={onClose} onContinue={go} />;

  return (
    <dialog ref={ref} className="modal" aria-labelledby="apply-title" onCancel={onClose}>
      <h2 id="apply-title">Apply to {match.company}</h2>
      <p>
        <strong>{match.title}</strong>
        <br />
        <span className="muted">A resume tailored to this job usually gets more replies. It only uses what's already on your resume.</span>
      </p>

      {match.postings.length > 1 && (
        <label className="field" style={{ marginBottom: 16 }}>
          <span>Posted in {match.postings.length} cities. Apply for:</span>
          <select className="select" value={postingIndex} onChange={(e) => setPostingIndex(Number(e.target.value))}>
            {match.postings.map((p, i) => <option key={p.url} value={i}>{p.location || "Location not listed"}</option>)}
          </select>
        </label>
      )}

      <div className="modal-stack">
        <button type="button" className="btn btn-primary" onClick={() => setStep("tailor")} autoFocus>
          Tailor my resume first
        </button>
        <button type="button" className="btn" onClick={go}>Apply with my current resume</button>
        <button type="button" className="chip-reset" onClick={onClose}>Cancel</button>
      </div>
    </dialog>
  );
}
