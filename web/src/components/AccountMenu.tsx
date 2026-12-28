// Top-right account button on every page: your initial + name. Click it to see your email and sign out.
import { useEffect, useRef, useState } from "react";
import type { AuthUser } from "./AuthGate";

interface Props {
  user: AuthUser;
  onSignOut?: () => Promise<void>; // not shown in the public demo
}

export function AccountMenu({ user, onSignOut }: Props) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const label = user.name || user.email;

  // Close when you click anywhere else or press Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    setBusy(true);
    await onSignOut?.();
  }

  return (
    <div className="account" ref={box}>
      <button type="button" className="account-button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)}>
        <span className="account-avatar" aria-hidden="true">{label.charAt(0).toUpperCase()}</span>
        <span className="account-name">{label}</span>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="account-menu" role="menu">
          <div className="account-who">
            <b>{user.name || "Signed in"}</b>
            <span className="muted">{user.email}</span>
          </div>
          {onSignOut && (
            <button type="button" role="menuitem" className="btn btn-small" disabled={busy} onClick={() => void signOut()}>
              {busy ? "Signing out…" : "Sign out"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
