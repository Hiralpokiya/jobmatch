// "Entry level ▾" button that opens a panel of level choices. You can pick more than one.
import { useEffect, useRef, useState } from "react";
import { LEVELS, type Level } from "../types";

const LABELS: Record<Level, string> = {
  internship: "Internship",
  entry: "Entry Level",
  mid: "Mid Level",
  experienced: "Experienced",
};

const HINTS: Record<Level, string> = {
  internship: "Intern and co-op titles",
  entry: "New grad, junior, or 0-2 years",
  mid: "Level II titles, or 3-4 years",
  experienced: "Senior, staff, lead, or 5+ years",
};

interface Props {
  value: Level[];
  onChange: (levels: Level[]) => void;
  disabled?: boolean;
}

export function LevelDropdown({ value, onChange, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  // Close when you click anywhere outside the dropdown, or press Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(level: Level) {
    const next = value.includes(level) ? value.filter((l) => l !== level) : [...value, level];
    if (next.length === 0) return; // at least one level must stay picked
    onChange(LEVELS.filter((l) => next.includes(l))); // keep the natural order
  }

  const summary = value.length === 1 ? LABELS[value[0]] : `${value.length} levels`;

  return (
    <div className="dd" ref={wrap}>
      <button
        type="button"
        className={`dd-button${open ? " open" : ""}`}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
      >
        {summary}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="dd-panel" role="group" aria-label="Experience level">
          <div className="dd-options">
            {LEVELS.map((l) => (
              <button
                key={l}
                type="button"
                className={`dd-option${value.includes(l) ? " picked" : ""}`}
                aria-pressed={value.includes(l)}
                title={HINTS[l]}
                onClick={() => toggle(l)}
              >
                {LABELS[l]}
              </button>
            ))}
          </div>
          <p className="dd-hint">Pick one or more. Hover a level to see what counts.</p>
        </div>
      )}
    </div>
  );
}
