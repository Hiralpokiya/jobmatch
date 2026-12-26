import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { deleteResume, fetchResumeStatus, uploadResume } from "../api";
import type { ResumeStatus } from "../types";

export function ResumeUpload({ onUploaded }: { onUploaded: () => void }) {
  const [status, setStatus] = useState<ResumeStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null); // points at the hidden file picker

  // On first load, ask the server whether a resume is already uploaded.
  useEffect(() => {
    fetchResumeStatus().then(setStatus).catch(() => setStatus(null));
  }, []);

  // Runs when you pick a file.
  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    setMessage(null);
    try {
      const result = await uploadResume(file);
      setMessage(`Read ${result.characters} characters from ${file.name}. Re-ranking your matches…`);
      setStatus(await fetchResumeStatus());
      onUploaded(); // tells App to reload matches
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  // Removes the saved resume (only when you click Remove).
  async function handleRemove() {
    setError(null);
    setMessage(null);
    try {
      await deleteResume();
      setStatus(await fetchResumeStatus());
      setMessage("Resume removed. Upload one to see match scores again.");
      onUploaded();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <section className="upload" aria-label="Your resume">
      <strong>Your resume</strong>
      {status?.hasResume ? (
        <span>
          <b>{status.filename}</b>
          {status.uploadedAt && ` · uploaded ${new Date(status.uploadedAt).toLocaleDateString()}`}
          {` · ${status.characters} characters. Jobs are scored against this resume until you remove it.`}
        </span>
      ) : (
        <span className="muted">No resume yet. Upload one to score jobs against it.</span>
      )}
      <div className="upload-actions">
        <button type="button" className="btn btn-primary" onClick={() => fileInput.current?.click()} disabled={uploading}>
          {uploading ? "Uploading…" : status?.hasResume ? "Replace resume" : "Upload resume (PDF or .txt)"}
        </button>
        {status?.hasResume && (
          <button type="button" className="btn" onClick={handleRemove} disabled={uploading}>
            Remove
          </button>
        )}
      </div>
      <input ref={fileInput} type="file" accept=".pdf,.txt" onChange={handleFile} hidden />
      {message && <span>{message}</span>}
      {error && <span className="error">{error}</span>}
    </section>
  );
}