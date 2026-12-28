// Left navigation. Clicking a page tells App which page to show.
// On phones and small tablets it becomes a slim top bar with a menu button (see styles.css).
import { useState } from "react";
import type { AuthUser } from "./AuthGate";
export type Page = "matches" | "applications" | "resumes" | "profile";

interface Props {
  user: AuthUser;
  onSignOut?: () => Promise<void>; // not shown in the public demo
  matchCount: number;
  companies: number;
  page: Page;
  onNavigate: (page: Page) => void;
}

export function Sidebar({ user, onSignOut, matchCount, companies, page, onNavigate: navigate }: Props) {
  const [open, setOpen] = useState(false); // mobile menu
  const onNavigate = (p: Page) => {
    setOpen(false);
    navigate(p);
  };
  return (
    <nav className={`sidebar${open ? " open" : ""}`} aria-label="Main">
      <div className="brand">
        <div className="brand-mark">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="6" />
            <path d="M20 20l-4.2-4.2" />
          </svg>
        </div>
        JobMatch
      </div>
      <button type="button" className="menu-toggle" aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen((o) => !o)}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
        </svg>
        <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
      </button>
      <div className="nav" id="main-nav">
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
        <div className="sidebar-user">
          <span className="who" title={user.email}>
            <b>{user.name || user.email}</b>
            {user.name && <span className="muted">{user.email}</span>}
          </span>
          {onSignOut && (
            <button type="button" className="btn btn-small" onClick={() => void onSignOut()}>
              Sign out
            </button>
          )}
        </div>
      </div>
      <div className="sidebar-note">
        Sources: Greenhouse, Lever, Ashby, SmartRecruiters and Workable job boards, plus Adzuna search. {companies} companies tracked.
      </div>
    </nav>
  );
}
