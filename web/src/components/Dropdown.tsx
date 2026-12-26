// One reusable dropdown for the filter row: a button with a summary, and a panel of choices.
//   multiple = true  -> pick several (at least one stays picked)
//   multiple = false -> pick exactly one (the panel closes after you pick)
//   searchable       -> adds a search box (for long lists like countries)
//   layout = "list"  -> one choice per row with its description underneath (radio style)
import { useEffect, useRef, useState, type ReactNode } from "react";

export interface Choice<T extends string> {
  value: T;
  label: string;
  hint?: string;   // shown on hover
  count?: number;  // e.g. how many jobs are in that country
}

interface Props<T extends string> {
  label: string;               // what the dropdown is for, read by screen readers
  summary: string;             // text on the button, e.g. "Last 7 days"
  choices: Choice<T>[];
  value: T[];
  onChange: (value: T[]) => void;
  multiple?: boolean;
  searchable?: boolean;
  disabled?: boolean;
  footer?: string;
  layout?: "chips" | "list";
  header?: ReactNode; // extra controls at the top of the panel (e.g. Show only / Hide)
  searchPlaceholder?: string;
}

export function Dropdown<T extends string>({
  label, summary, choices, value, onChange, multiple = true, searchable = false, disabled, footer, layout = "chips", header, searchPlaceholder = "Search",
}: Props<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrap = useRef<HTMLDivElement>(null);

  // Close on a click outside or on Escape.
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

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  function pick(v: T) {
    if (!multiple) {
      onChange([v]);
      setOpen(false);
      return;
    }
    const next = value.includes(v) ? value.filter((x) => x !== v) : [...value, v];
    if (next.length === 0) return; // keep at least one
    onChange(choices.map((c) => c.value).filter((x) => next.includes(x))); // keep list order
  }

  const shown = query
    ? choices.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()))
    : choices;

  return (
    <div className="dd" ref={wrap}>
      <button
        type="button"
        className={`dd-button${open ? " open" : ""}`}
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`${label}: ${summary}`}
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
      >
        {summary}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className={`dd-panel${searchable ? " dd-panel-wide" : ""}`} role="group" aria-label={label}>
          {header}
          {searchable && (
            <input
              type="search"
              className="dd-search"
              placeholder={searchPlaceholder}
              aria-label={`Search ${label.toLowerCase()}`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoFocus
            />
          )}
          {layout === "list" ? (
            <div className="dd-list" role="radiogroup" aria-label={label}>
              {shown.map((c) => (
                <button
                  key={c.value}
                  type="button"
                  role="radio"
                  aria-checked={value.includes(c.value)}
                  className={`dd-row${value.includes(c.value) ? " picked" : ""}`}
                  onClick={() => pick(c.value)}
                >
                  <span className="dd-radio" aria-hidden="true" />
                  <span>
                    <span className="dd-row-label">{c.label}</span>
                    {c.hint && <span className="dd-row-hint">{c.hint}</span>}
                  </span>
                </button>
              ))}
            </div>
          ) : (
          <div className={`dd-options${searchable ? " dd-options-scroll" : ""}`}>
            {shown.map((c) => (
              <button
                key={c.value}
                type="button"
                className={`dd-option${value.includes(c.value) ? " picked" : ""}`}
                aria-pressed={value.includes(c.value)}
                title={c.hint}
                onClick={() => pick(c.value)}
              >
                {multiple && value.includes(c.value) && <span aria-hidden="true">✓ </span>}
                {c.label}
                {c.count !== undefined && <span className="dd-count">{c.count.toLocaleString()}</span>}
              </button>
            ))}
            {shown.length === 0 && <p className="dd-hint">Nothing matches "{query}".</p>}
          </div>
          )}
          {footer && <p className="dd-hint">{footer}</p>}
        </div>
      )}
    </div>
  );
}
