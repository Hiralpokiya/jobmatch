// The filter row: date posted, country, level, work type, sponsorship and roles.
// Every filter has an "Any" choice (its rule is switched off); the list starts with all of them on Any.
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

// "Needs sponsorship" keeps two rules on: no "we don't sponsor" jobs, and no citizenship/clearance jobs.
const SPONSOR_RULES: Rule[] = ["sponsorship", "clearance"];
const SPONSORSHIP: Choice<"needs" | "none">[] = [
  { value: "none", label: "Any", hint: "Every job, sponsor or not." },
  { value: "needs", label: "Needs sponsorship", hint: "Hide jobs that can't sponsor a visa or need citizenship or a clearance." },
];

interface Props {
  filters: FilterOptions;
  countryCounts: { name: string; count: number }[];
  roleCounts: { name: string; count: number }[];
  onChange: (filters: FilterOptions) => void;
  disabled?: boolean;
}

// "United States", "United States + 1", "3 countries"
function listSummary(values: string[], labelOf: (v: string) => string, noun: string) {
  if (values.length === 1) return labelOf(values[0]);
  if (values.length === 2) return `${labelOf(values[0])} + 1`;
  return `${values.length} ${noun}`;
}

const ANY = "__any";

export function Filters({ filters, countryCounts, roleCounts, onChange, disabled }: Props) {
  const set = (patch: Partial<FilterOptions>) => onChange({ ...filters, ...patch });
  const isAny = (rule: Rule) => filters.off.includes(rule);

  // A dropdown with an "Any" choice on top. Picking Any switches the rule off; picking a value while
  // on Any switches it back on with just that value.
  function anyAware<K extends "countries" | "levels" | "workTypes" | "roles">(rule: Rule, key: K) {
    const current = filters[key] as string[];
    return {
      value: isAny(rule) ? [ANY] : current,
      onChange: (next: string[]) => {
        const picked = next.filter((v) => v !== ANY);
        if (!isAny(rule) && next.includes(ANY)) return set({ off: [...new Set([...filters.off, rule])] });
        if (isAny(rule)) {
          if (picked.length) set({ off: filters.off.filter((r) => r !== rule), [key]: picked } as Partial<FilterOptions>);
          return;
        }
        set({ [key]: picked.length ? picked : current } as Partial<FilterOptions>);
      },
    };
  }

  const roleChoices: Choice<string>[] = [{ value: ANY, label: "All roles" }, ...roleCounts.map((r) => ({ value: r.name, label: r.name, count: r.count }))];
  const roleSummary = isAny("role")
    ? "All roles"
    : filters.roleMode === "hide"
      ? `Hiding ${filters.roles.length === 1 ? filters.roles[0] : `${filters.roles.length} roles`}`
      : listSummary(filters.roles, (v) => v, "roles");
  const roleModeSwitch = (
    <div className="segmented" role="radiogroup" aria-label="Role filter mode">
      {(["show", "hide"] as const).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={filters.roleMode === m}
          className={filters.roleMode === m ? "on" : ""}
          onClick={() => set({ roleMode: m })}
        >
          {m === "show" ? "Show only" : "Hide"}
        </button>
      ))}
    </div>
  );
  const changed = JSON.stringify(filters) !== JSON.stringify(DEFAULT_FILTERS);

  // Countries: US first, "Not listed" last, others by number of jobs. Keep picked ones even if no jobs today.
  const known = new Map(countryCounts.map((c) => [c.name, c.count]));
  for (const c of filters.countries) if (!known.has(c)) known.set(c, 0);
  const countryChoices: Choice<string>[] = [{ value: ANY, label: "Any country" }, ...[...known]
    .sort(([a, x], [b, y]) => (a === "United States" ? -1 : b === "United States" ? 1 : a === "Not listed" ? 1 : b === "Not listed" ? -1 : y - x))
    .map(([name, count]) => ({ value: name, label: name === "Not listed" ? "Not listed (often remote)" : name, count }))];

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
          summary={isAny("location") ? "Any country" : listSummary(filters.countries.filter((c) => c !== "Not listed").length ? filters.countries.filter((c) => c !== "Not listed") : filters.countries, (v) => v, "countries")}
          choices={countryChoices}
          {...anyAware("location", "countries")}
          searchable
          disabled={disabled}
          footer='"Not listed" covers postings that only say "Remote".'
        />
        <Dropdown
          label="Experience level"
          summary={isAny("level") ? "Any level" : listSummary(filters.levels, (v) => LEVEL_CHOICES[v as Level].label, "levels")}
          choices={[{ value: ANY, label: "Any level" }, ...LEVELS.map((l) => LEVEL_CHOICES[l])]}
          {...anyAware("level", "levels")}
          disabled={disabled}
          footer="Hover a level to see what counts."
        />
        <Dropdown
          label="Work type"
          summary={isAny("worktype") || filters.workTypes.length === 3 ? "Any work type" : filters.workTypes.map((w) => WORK_LABELS[w]).join(" or ")}
          choices={[{ value: ANY, label: "Any work type" }, ...WORK_TYPES.map((w) => ({ value: w, label: WORK_LABELS[w] }))]}
          {...anyAware("worktype", "workTypes")}
          disabled={disabled}
        />

        <Dropdown
          label="Sponsorship"
          summary={needsSponsorship ? "Needs sponsorship" : "Sponsorship: any"}
          choices={SPONSORSHIP}
          value={[needsSponsorship ? "needs" : "none"]}
          multiple={false}
          layout="list"
          onChange={([v]) => setSponsorship(v === "needs")}
          disabled={disabled}
        />

        <Dropdown
          label="Roles"
          summary={roleSummary}
          choices={roleChoices}
          {...anyAware("role", "roles")}
          searchable
          searchPlaceholder="Search role"
          header={roleModeSwitch}
          disabled={disabled}
          footer={isAny("role") ? "Every role is shown." : filters.roleMode === "show" ? "Only jobs in the picked roles are shown." : "Jobs in the picked roles are hidden."}
        />


        {changed && (
          <button type="button" className="chip-reset" onClick={() => onChange(DEFAULT_FILTERS)} disabled={disabled}>
            Clear filters
          </button>
        )}
      </div>
    </div>
  );
}
