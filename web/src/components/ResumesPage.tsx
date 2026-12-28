// Resumes page: a list of your resumes on the left, the selected one on the right.
// You can upload one per role, edit its text, pick which one jobs are scored against, or delete it.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { activateResume, addResume, fetchResumeById, fetchResumes, removeResume, saveResume } from "../api";
import type { ResumeSummary } from "../types";
import { ResumePreview } from "./ResumePreview";

// The server allows 5 uploaded resumes; versions tailored for one job don't count (they show on the Applications board).
const MAX_RESUMES = 5;

export function ResumesPage({ onActiveChanged }: { onActiveChanged: () => void }) {
  const [resumes, setResumes] = useState<ResumeSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  // Editor fields for the selected resume.
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [savedContent, setSavedContent] = useState(""); // to know if there are unsaved edits
  const [savedName, setSavedName] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"preview" | "edit">("preview");

  // Upload form.
  const [newName, setNewName] = useState("");
  const [newFile, setNewFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  async function refreshList(selectId?: number) {
    const list = await fetchResumes();
    setResumes(list);
    setSelectedId((current) => selectId ?? (list.some((r) => r.id === current) ? current : list[0]?.id ?? null));
  }

  useEffect(() => {
    refreshList().catch((err) => setError(`${(err as Error).message}. Is the database running? (docker compose up -d)`));
  }, []);

  // Load the full text whenever you pick a different resume.
  useEffect(() => {
    if (selectedId === null) return;
    fetchResumeById(selectedId)
      .then((r) => {
        setName(r.name);
        setSavedName(r.name);
        setContent(r.content);
        setSavedContent(r.content);
      })
      .catch((err) => setError((err as Error).message));
  }, [selectedId]);

  const selected = resumes.find((r) => r.id === selectedId) ?? null;
  const dirty = content !== savedContent || name !== savedName;

  // Wraps every action: clears old messages, shows errors, disables buttons while running.
  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      setMessage(await action());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function selectResume(id: number) {
    if (dirty && !window.confirm("You have unsaved edits. Discard them?")) return;
    setMessage(null);
    setMode("preview");
    setSelectedId(id);
  }

  async function handleUpload(e: FormEvent) {
    e.preventDefault();
    const file = newFile;
    if (!file) {
      setError("Choose a PDF or .txt file first.");
      return;
    }
    await run(async () => {
      const created = await addResume(file, newName.trim());
      setNewName("");
      setNewFile(null);
      if (fileInput.current) fileInput.current.value = "";
      await refreshList(created.id);
      if (created.isActive) onActiveChanged();
      return `Added "${created.name}" (${created.characters.toLocaleString()} characters).`;
    });
  }

  const handleSave = () =>
    run(async () => {
      if (!selected) return "";
      const updated = await saveResume(selected.id, name.trim(), content);
      setSavedName(updated.name);
      setSavedContent(updated.content);
      await refreshList(updated.id);
      if (updated.isActive) onActiveChanged();
      setMode("preview");
      return updated.isActive ? "Saved. Your matches will be re-scored with this version." : "Saved.";
    });

  const handleActivate = () =>
    run(async () => {
      if (!selected) return "";
      await activateResume(selected.id);
      await refreshList(selected.id);
      onActiveChanged();
      return `Jobs are now scored against "${selected.name}".`;
    });

  const handleDelete = () =>
    run(async () => {
      if (!selected || !window.confirm(`Delete "${selected.name}"? This can't be undone.`)) return "";
      await removeResume(selected.id);
      setSelectedId(null);
      await refreshList();
      if (selected.isActive) onActiveChanged();
      return `Deleted "${selected.name}".`;
    });

  return (
    <div className="resumes">
      <aside className="resume-list" aria-label="Your resumes">
        <form className="upload" onSubmit={handleUpload}>
          <strong>Add a resume <span className="muted">({resumes.length} of {MAX_RESUMES})</span></strong>
          {resumes.length >= MAX_RESUMES && <p className="muted upload-full">You have {MAX_RESUMES} resumes. Delete one to add another. Versions tailored for a job are kept with that application, not here.</p>}
          <div className="field">
            <label htmlFor="resume-role">Role it's for</label>
            <input id="resume-role" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Full-stack, Data engineer" maxLength={80} />
          </div>
          <input ref={fileInput} type="file" accept=".pdf,.txt" hidden onChange={(e) => setNewFile(e.target.files?.[0] ?? null)} />
          <button type="button" className="file-pick" onClick={() => fileInput.current?.click()}>
            {newFile ? <><b>{newFile.name}</b><span className="muted">Change file</span></> : <><b>Choose a file</b><span className="muted">PDF or .txt</span></>}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !newFile || resumes.length >= MAX_RESUMES}>{busy ? "Uploading…" : "Upload"}</button>
        </form>

        {resumes.length === 0 && !error && <p className="muted">No resumes yet. Upload one for each kind of role you apply to.</p>}
        {resumes.map((r) => (
          <button
            key={r.id}
            type="button"
            className={`resume-item${r.id === selectedId ? " selected" : ""}`}
            aria-current={r.id === selectedId ? "true" : undefined}
            onClick={() => selectResume(r.id)}
          >
            <span className="resume-item-top">
              <b>{r.name}</b>
              {r.isActive && <span className="tag">Used for matching</span>}
            </span>
            <span className="muted">{r.filename ?? "edited text"} · {new Date(r.updatedAt).toLocaleDateString()}</span>
          </button>
        ))}
      </aside>

      <section className="resume-editor" aria-label="Selected resume">
        {error && <div className="error">{error}</div>}
        {message && <div className="result ok" role="status">{message}</div>}
        {selected ? (
          <>
            <header className="resume-head">
              <div>
                <h2>{savedName}</h2>
                <span className="muted">
                  {selected.filename ?? "Edited text"} · updated {new Date(selected.updatedAt).toLocaleDateString()} · {content.length.toLocaleString()} characters
                </span>
              </div>
              {selected.isActive ? (
                <span className="tag">Used for matching</span>
              ) : (
                <button type="button" className="btn btn-small" onClick={handleActivate} disabled={busy || dirty} title={dirty ? "Save your edits first" : undefined}>
                  Use for matching
                </button>
              )}
            </header>

            <div className="tabs" role="tablist" aria-label="View">
              <button type="button" role="tab" aria-selected={mode === "preview"} onClick={() => setMode("preview")}>Preview</button>
              <button type="button" role="tab" aria-selected={mode === "edit"} onClick={() => setMode("edit")}>Edit{dirty ? " •" : ""}</button>
            </div>

            {mode === "preview" ? (
              <ResumePreview text={content} />
            ) : (
              <>
                <div className="field">
                  <label htmlFor="resume-name">Role this resume is for</label>
                  <input id="resume-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
                </div>
                <div className="field">
                  <label htmlFor="resume-text">Resume text</label>
                  <textarea id="resume-text" className="resume-text" value={content} onChange={(e) => setContent(e.target.value)} spellCheck />
                  <span className="hint">Tip: put each bullet on its own line starting with "•", and section names in CAPITALS. Preview shows how it reads.</span>
                </div>
              </>
            )}

            <div className="editor-actions">
              {mode === "edit" && (
                <button type="button" className="btn btn-primary" onClick={handleSave} disabled={busy || !dirty}>
                  {dirty ? "Save changes" : "No changes"}
                </button>
              )}
              {mode === "edit" && dirty && (
                <button type="button" className="btn" onClick={() => { setContent(savedContent); setName(savedName); }} disabled={busy}>
                  Discard
                </button>
              )}
              <button type="button" className="btn btn-danger" onClick={handleDelete} disabled={busy}>Delete</button>
            </div>
            <p className="muted" style={{ fontSize: 12, margin: 0 }}>
              Editing changes the text JobMatch scores against. It doesn't change your original PDF.
            </p>
          </>
        ) : (
          <div className="state">Select a resume, or upload your first one.</div>
        )}
      </section>
    </div>
  );
}
