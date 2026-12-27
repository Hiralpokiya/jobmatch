// Left navigation. Clicking a page tells App which page to show (no router needed for two pages).
export type Page = "matches" | "applications" | "resumes" | "profile";

interface Props {
  matchCount: number;
  companies: number;
  page: Page;
  onNavigate: (page: Page) => void;
}

export function Sidebar({ matchCount, companies, page, onNavigate }: Props) {
  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <div className="brand-mark">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.2-4.2" />
          </svg>
        </div>
        JobMatch
      </div>
      <div className="nav">
        <button type="button" className={page === "matches" ? "active" : ""} aria-current={page === "matches" ? "page" : undefined} onClick={() => onNavigate("matches")}>
          Matches <span>{matchCount}</span>
        </button>
        <button type="button" className={page === "applications" ? "active" : ""} aria-current={page === "applications" ? "page" : undefined} onClick={() => onNavigate("applications")}>
          Applications
        </button>
        <button type="button" className={page === "resumes" ? "active" : ""} aria-current={page === "resumes" ? "page" : undefined} onClick={() => onNavigate("resumes")}>
          Resumes
        </button>
        <button type="button" className={page === "profile" ? "active" : ""} aria-current={page === "profile" ? "page" : undefined} onClick={() => onNavigate("profile")}>
          Profile &amp; autofill
        </button>
      </div>
      <div className="sidebar-note">
        Sources: Greenhouse, Lever, Ashby, SmartRecruiters and Workable job boards, plus Adzuna search. {companies} companies tracked.
      </div>
    </nav>
  );
}
