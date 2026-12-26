import { useState } from "react";
import { ResumeUpload } from "./ResumeUpload";
import { ScoreJob } from "./ScoreJob";

type Tab = "resume" | "job";

export function MatchTools({ onResumeUploaded }: { onResumeUploaded: () => void }) {
  const [tab, setTab] = useState<Tab>("resume");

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
      {tab === "resume" ? <ResumeUpload onUploaded={onResumeUploaded} /> : <ScoreJob />}
    </section>
  );
}