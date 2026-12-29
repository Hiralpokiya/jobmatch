// "Resume match" section in the job panel: which of the job's skills are on your resume,
// which are missing (gaps, never added for you), and a button to tailor your resume.
import { useEffect, useState } from "react";
import { fetchKeywords } from "../api";
import type { KeywordReport, Match } from "../types";
import { TailorDialog } from "./TailorDialog";

interface Props {
  match: Match;
  onReport: (report: KeywordReport | null) => void; // the referral note uses your matched skills
}

export function ResumeMatch({ match, onReport }: Props) {
  const [report, setReport] = useState<KeywordReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tailoring, setTailoring] = useState(false);

  useEffect(() => {
    let ignore = false;
    setReport(null);
    setError(null);
    onReport(null);
    fetchKeywords(match.id)
      .then((r) => { if (!ignore) { setReport(r); onReport(r); } })
      .catch((err) => { if (!ignore) setError((err as Error).message); });
    return () => { ignore = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [match.id]);

  const total = report ? report.matched.length + report.missing.length : 0;

  return (
    <div className="assist">
      <h3>Resume match</h3>
      {error && <p className="muted assist-note">{error}</p>}
      {!report && !error && <p className="muted assist-note">Checking your resume against this job…</p>}
      {report && total === 0 && <p className="muted assist-note">This posting doesn't list skills we recognise.</p>}
      {report && total > 0 && (
        <>
          <p className="assist-note">
            <b>{report.matched.length} of {total}</b> skills in this job are on your resume.
          </p>
          <div className="tags">
            {report.matched.map((s) => <span key={s} className="tag tag-have">✓ {s}</span>)}
            {report.missing.map((s) => <span key={s} className="tag tag-gap">{s}</span>)}
          </div>
          {report.missing.length > 0 && (
            <p className="muted assist-note">
              Grey = not on your resume. Tailoring never adds these. If you really have one, add it on the Resumes page.
            </p>
          )}
        </>
      )}
      <button type="button" className="btn" onClick={() => setTailoring(true)} disabled={!!error}>
        Tailor my resume for this job
      </button>
      {tailoring && <TailorDialog target={match} onClose={() => setTailoring(false)} />}
    </div>
  );
}
