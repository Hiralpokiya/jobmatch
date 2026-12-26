import { useState, type FormEvent } from "react";
import { scoreJob } from "../api";
import type { ScoreResult } from "../types";

export function ScoreJob() {
  const [title, setTitle] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

    async function handleSubmit(e: FormEvent) {
    e.preventDefault();          // stop the browser from reloading the page
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      setResult(await scoreJob({ title, description, location }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }
    return (
    <form className="score-box" onSubmit={handleSubmit}>
      <h2>Score any job</h2>
      <div className="fields-row">
        <label className="field">
          Job title
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>
        <label className="field">
          Location
          <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="e.g. Irvine, CA or Remote" />
        </label>
      </div>
      <label className="field">
        Job description
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} required />
      </label>
      <button type="submit" className="btn btn-primary" disabled={loading}>
        {loading ? "Scoring…" : "Score this job"}
      </button>
      {error && <div className="error">{error}</div>}
      {result && (
        <div className={result.eligible ? "result ok" : "result blocked"}>
          <strong>
            {result.eligible ? "Eligible" : "Not a fit"}
            {result.score !== null && ` · match ${result.score.toFixed(2)}`}
          </strong>
          <div className="tags">
            {(result.reasons.length ? result.reasons : ["passes all rules"]).map((r) => (
              <span key={r} className="tag">{r}</span>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}