// Stronger bullets: AI suggestions for single bullets (reworded only, no new facts). Tick the ones
// you want and they replace those bullets in your resume text.
import { useState } from "react";
import { bulletsFor, type TailorTarget } from "../api";
import { applyBullets } from "../resumeFormat";
import type { BulletSuggestion } from "../types";
import { Rich } from "./ResumePreview";

export function BulletsPanel({ target, text, onApply }: { target: TailorTarget; text: string; onApply: (next: string, count: number) => void }) {
  const [list, setList] = useState<BulletSuggestion[] | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [dropped, setDropped] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function suggest() {
    setBusy(true);
    setError(null);
    try {
      const r = await bulletsFor(target, text);
      setList(r.suggestions);
      setDropped(r.dropped);
      setKeep(new Set(r.suggestions.map((_, i) => i)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!list) return;
    const chosen = list.filter((_, i) => keep.has(i));
    onApply(applyBullets(text, chosen), chosen.length);
    setList(list.filter((_, i) => !keep.has(i)));
    setKeep(new Set());
  }

  const toggle = (i: number) => setKeep((k) => { const n = new Set(k); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <div className="bullets-panel">
      <div className="bullets-head">
        <div>
          <h3>Stronger bullets</h3>
          <p className="muted">Better verbs and this job's wording, with your real numbers in <b>bold</b>. Suggestions that would add anything not on your resume are thrown out.</p>
        </div>
        <button type="button" className="btn" onClick={suggest} disabled={busy}>{busy ? "Thinking… (10–20 s)" : list ? "Suggest again" : "Suggest stronger bullets"}</button>
      </div>
      {error && <div className="error">{error}</div>}
      {list && list.length === 0 && <p className="muted">{dropped ? `No safe suggestions (${dropped} added facts and were thrown out).` : "Your bullets already read well for this job."}</p>}
      {list && list.length > 0 && (
        <>
          <ul className="bullet-list">
            {list.map((s, i) => (
              <li key={s.original} className={keep.has(i) ? "on" : ""}>
                <label>
                  <input type="checkbox" checked={keep.has(i)} onChange={() => toggle(i)} />
                  <div>
                    <p className="bullet-old">{s.original}</p>
                    <p className="bullet-new"><Rich text={s.improved} /></p>
                    {s.why && <p className="bullet-why">{s.why}</p>}
                  </div>
                </label>
              </li>
            ))}
          </ul>
          {dropped > 0 && <p className="muted small">{dropped} suggestion{dropped > 1 ? "s" : ""} added facts not on your resume and {dropped > 1 ? "were" : "was"} thrown out.</p>}
          <button type="button" className="btn btn-primary" onClick={apply} disabled={!keep.size}>Use {keep.size} in my resume</button>
        </>
      )}
    </div>
  );
}
