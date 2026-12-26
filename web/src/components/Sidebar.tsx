// Left navigation. Only "Matches" exists so far; the rest are placeholders for later weeks.
interface Props {
  matchCount: number;
  companies: number;
}

export function Sidebar({ matchCount, companies }: Props) {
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
        <a href="#" className="active">Matches <span>{matchCount}</span></a>
        <a href="#">Applications</a>
        <a href="#">Referrals</a>
        <a href="#">Resume</a>
        <a href="#">Companies</a>
      </div>
      <div className="sidebar-note">
        Sources: Greenhouse, Lever and Ashby public job boards. {companies} companies tracked.
      </div>
    </nav>
  );
}
