// Account row at the bottom of the sidebar: initials, name and email. Click it to sign out.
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
  // "Hiral Pokiya" -> "HP", "ada" -> "A", no name -> first letter of the email
  const initials = (user.name.trim() ? user.name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]) : [user.email[0]]).join("").toUpperCase();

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
        <span className="account-avatar" aria-hidden="true">{initials}</span>
        <span className="account-text">
          <span className="account-name">{user.name || user.email}</span>
          {user.name && (
            // <wbr> lets a long address wrap before the "@" instead of being cut off
            <span className="account-email" title={user.email}>
              {user.email.split("@")[0]}<wbr />@{user.email.split("@")[1]}
            </span>
          )}
        </span>
      </button>
      {open && (
        <div className="account-menu" role="menu">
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
