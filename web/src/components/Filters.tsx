// The filter row: date posted, country, level and work type dropdowns, then on/off pills.
// "No 'no sponsorship'" is locked on: those jobs would reject you on visa grounds.
import { DEFAULT_FILTERS, LEVELS, WORK_TYPES, type FilterOptions, type Level, type Rule, type WorkType } from "../types";
import { Dropdown, type Choice } from "./Dropdown";

const POSTED: Choice<string>[] = [
  { value: "6", label: "Last 6 hours" },
  { value: "24", label: "Last 24 hours" },
  { value: "168", label: "Last 7 days" },
  { value: "336", label: "Last 14 days" },
  { value: "720", label: "Last 30 days" },
  { value: "all", label: "All time" },
];

const LEVEL_CHOICES: Record<Level, Choice<Level>> = {
  internship: { value: "internship", label: "Internship", hint: "Intern and co-op titles" },
  entry: { value: "entry", label: "Entry level", hint: "New grad, junior, or 0-2 years" },
  mid: { value: "mid", label: "Mid level", hint: "Level II titles, or 3-4 years" },
  experienced: { value: "experienced", label: "Experienced", hint: "Senior, staff, lead, or 5+ years" },
};

const WORK_LABELS: Record<WorkType, string> = { remote: "Remote", hybrid: "Hybrid", onsite: "On-site" };

const PILLS: { rule: Extract<Rule, "role">; label: string; offLabel: string }[] = [
  { rule: "role", label: "Software and data roles", offLabel: "All job types" },
];

// "Needs sponsorship" keeps two rules on: no "we don't sponsor" jobs, and no citizenship/clearance jobs.
const SPONSOR_RULES: Rule[] = ["sponsorship", "clearance"];
const SPONSORSHIP: Choice<"needs" | "none">[] = [
  { value: "none", label: "No sponsorship needed", hint: "Every job, sponsor or not." },
  { value: "needs", label: "Needs sponsorship", hint: "Hide jobs that can't sponsor a visa or need citizenship or a clearance." },
];

interface Props {
  filters: FilterOptions;
  countryCounts: { name: string; count: number }[];
  onChange: (filters: FilterOptions) => void;
  disabled?: boolean;
}

// "United States", "United States + 1", "3 countries"
function listSummary(values: string[], labelOf: (v: string) => string, noun: string) {
  if (values.length === 1) return labelOf(values[0]);
  if (values.length === 2) return `${labelOf(values[0])} + 1`;
  return `${values.length} ${noun}`;
}

export function Filters({ filters, countryCounts, onChange, disabled }: Props) {
  const set = (patch: Partial<FilterOptions>) => onChange({ ...filters, ...patch });
  const isOn = (rule: Rule) => !filters.off.includes(rule);
  const toggle = (rule: Rule) => set({ off: isOn(rule) ? [...filters.off, rule] : filters.off.filter((r) => r !== rule) });
  const changed = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  // Countries: US first, "Not listed" last, others by number of jobs. Keep picked ones even if no jobs today.
  const known = new Map(countryCounts.map((c) => [c.name, c.count]));
  for (const c of filters.countries) if (!known.has(c)) known.set(c, 0);
  const countryChoices: Choice<string>[] = [...known]
    .sort(([a, x], [b, y]) => (a === "United States" ? -1 : b === "United States" ? 1 : a === "Not listed" ? 1 : b === "Not listed" ? -1 : y - x))
    .map(([name, count]) => ({ value: name, label: name === "Not listed" ? "Not listed (often remote)" : name, count }));

  const needsSponsorship = SPONSOR_RULES.every((r) => !filters.off.includes(r));
  const setSponsorship = (needs: boolean) =>
    set({ off: needs ? filters.off.filter((r) => !SPONSOR_RULES.includes(r)) : [...new Set([...filters.off, ...SPONSOR_RULES])] });

  const postedValue = filters.postedWithinHours === null ? "all" : String(filters.postedWithinHours);
  const postedLabel = POSTED.find((p) => p.value === postedValue)?.label ?? "All time";

  return (
    <div className="filters" role="group" aria-label="Filters">
      <div className="chips">
        <Dropdown
          label="Date posted"
          summary={postedLabel}
          choices={POSTED}
          value={[postedValue]}
          multiple={false}
          onChange={([v]) => set({ postedWithinHours: v === "all" ? null : Number(v) })}
          disabled={disabled}
          footer="Jobs without a posting date only show under All time."
        />
        <Dropdown
          label="Country"
          summary={listSummary(filters.countries.filter((c) => c !== "Not listed").length ? filters.countries.filter((c) => c !== "Not listed") : filters.countries, (v) => v, "countries")}
          choices={countryChoices}
          value={filters.countries}
          onChange={(countries) => set({ countries })}
          searchable
          disabled={disabled}
          footer='"Not listed" covers postings that only say "Remote".'
        />
        <Dropdown
          label="Experience level"
          summary={listSummary(filters.levels, (v) => LEVEL_CHOICES[v as Level].label, "levels")}
          choices={LEVELS.map((l) => LEVEL_CHOICES[l])}
          value={filters.levels}
          onChange={(levels) => set({ levels })}
          disabled={disabled}
          footer="Hover a level to see what counts."
        />
        <Dropdown
          label="Work type"
          summary={filters.workTypes.length === 3 ? "Remote, hybrid or on-site" : filters.workTypes.map((w) => WORK_LABELS[w]).join(" or ")}
          choices={WORK_TYPES.map((w) => ({ value: w, label: WORK_LABELS[w] }))}
          value={filters.workTypes}
          onChange={(workTypes) => set({ workTypes })}
          disabled={disabled}
        />

        <Dropdown
          label="Sponsorship"
          summary={needsSponsorship ? "Needs sponsorship" : "No sponsorship needed"}
          choices={SPONSORSHIP}
          value={[needsSponsorship ? "needs" : "none"]}
          multiple={false}
          layout="list"
          onChange={([v]) => setSponsorship(v === "needs")}
          disabled={disabled}
        />

        {PILLS.map((p) => (
          <button
            key={p.rule}
            type="button"
            className={`chip chip-toggle${isOn(p.rule) ? " on" : ""}`}
            aria-pressed={isOn(p.rule)}
            onClick={() => toggle(p.rule)}
            disabled={disabled}
          >
            {isOn(p.rule) ? `✓ ${p.label}` : p.offLabel}
          </button>
        ))}


        {changed && (
          <button type="button" className="chip-reset" onClick={() => onChange(DEFAULT_FILTERS)} disabled={disabled}>
            Reset filters
          </button>
        )}
      </div>
    </div>
  );
}
