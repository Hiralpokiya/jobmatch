import { useEffect, useState } from "react";
import { fetchResumeStatus } from "../api";
import type { ResumeStatus } from "../types";
import { ScoreJob } from "./ScoreJob";

type Tab = "resume" | "job";

export function MatchTools({ onManageResumes }: { onManageResumes: () => void }) {
  const [tab, setTab] = useState<Tab>("resume");
  const [status, setStatus] = useState<ResumeStatus | null>(null);

  useEffect(() => {
    fetchResumeStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  return (
    <section className="tools">
      <div className="tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === "resume"} onClick={() => setTab("resume")}>
          My resume
        </button>
        <button type="button" role="tab" aria-selected={tab === "job"} onClick={() => setTab("job")}>
          Score a job
        </button>
      </div>
      {tab === "resume" ? (
        <section className="upload" aria-label="Resume used for matching">
          <strong>Resume used for matching</strong>
          {status?.hasResume ? (
            <span>
              <b>{status.filename}</b> · {status.characters.toLocaleString()} characters
            </span>
          ) : (
            <span className="muted">No resume selected. Add one to see how well each job fits.</span>
          )}
          <button type="button" className="btn btn-primary" onClick={onManageResumes}>
            {status?.hasResume ? "Switch or edit resumes" : "Add a resume"}
          </button>
        </section>
      ) : (
        <ScoreJob />
      )}
    </section>
  );
}
