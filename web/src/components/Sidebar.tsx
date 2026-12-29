// Left navigation. Clicking a page tells App which page to show.
// On phones and small tablets it becomes a slim top bar with a menu button (see styles.css).
import { useState } from "react";
import type { AuthUser } from "./AuthGate";
import { AccountMenu } from "./AccountMenu";
export type Page = "matches" | "applications" | "inbox" | "resumes" | "interview" | "profile";

interface Props {
  user: AuthUser;
  onSignOut?: () => Promise<void>; // not shown in the public demo
  matchCount: number | null; // null = jobs not loaded yet (e.g. you opened another page first)
  unreadEmails?: number;     // unread job emails in the Inbox
  page: Page;
  onNavigate: (page: Page) => void;
}

export function Sidebar({ user, onSignOut, unreadEmails = 0, matchCount, page, onNavigate: navigate }: Props) {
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
          Jobs {matchCount !== null && <span>{matchCount.toLocaleString()}</span>}
        </button>
        <button type="button" className={page === "applications" ? "active" : ""} aria-current={page === "applications" ? "page" : undefined} onClick={() => onNavigate("applications")}>
          Applications
        </button>
        <button type="button" className={page === "inbox" ? "active" : ""} aria-current={page === "inbox" ? "page" : undefined} onClick={() => onNavigate("inbox")}>
          Inbox {unreadEmails > 0 && <span className="nav-badge" aria-label={`${unreadEmails} unread`}>{unreadEmails}</span>}
        </button>
        <button type="button" className={page === "resumes" ? "active" : ""} aria-current={page === "resumes" ? "page" : undefined} onClick={() => onNavigate("resumes")}>
          Resumes
        </button>
        <button type="button" className={page === "interview" ? "active" : ""} aria-current={page === "interview" ? "page" : undefined} onClick={() => onNavigate("interview")}>
          Interview
        </button>
        <button type="button" className={page === "profile" ? "active" : ""} aria-current={page === "profile" ? "page" : undefined} onClick={() => onNavigate("profile")}>
          Profile &amp; autofill
        </button>
      </div>
      <AccountMenu user={user} onSignOut={onSignOut} />
    </nav>
  );
}
