// Page numbers under the job list: ‹ Previous  1 2 3 … 651  Next ›
// Shows the first and last page, and two pages either side of the current one.
interface Props {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  disabled?: boolean;
}

// [1, "…", 4, 5, 6, 7, 8, "…", 651]
export function pageList(page: number, pages: number): (number | "…")[] {
  const want = new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2].filter((p) => p >= 1 && p <= pages));
  const sorted = [...want].sort((a, b) => a - b);
  const out: (number | "…")[] = [];
  sorted.forEach((p, i) => {
    if (i > 0 && p - sorted[i - 1] > 1) out.push("…");
    out.push(p);
  });
  return out;
}

export function Pagination({ page, pageSize, total, onPage, disabled }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav className="pagination" aria-label="Job list pages">
      <span className="muted pagination-range">{from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}</span>
      <div className="pagination-buttons">
        <button type="button" className="page-btn" onClick={() => onPage(page - 1)} disabled={disabled || page <= 1} aria-label="Previous page">‹ Previous</button>
        {pageList(page, pages).map((p, i) =>
          p === "…" ? (
            <span key={`gap-${i}`} className="page-gap" aria-hidden="true">…</span>
          ) : (
            <button key={p} type="button" className={`page-btn num${p === page ? " current" : ""}`} aria-current={p === page ? "page" : undefined} onClick={() => onPage(p)} disabled={disabled}>
              {p}
            </button>
          ),
        )}
        <button type="button" className="page-btn" onClick={() => onPage(page + 1)} disabled={disabled || page >= pages} aria-label="Next page">Next ›</button>
      </div>
    </nav>
  );
}
