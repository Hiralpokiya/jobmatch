// Sign in / create account. Email + password, or Continue with Google (when it's set up on the server).
import { useState, type FormEvent } from "react";
import type { AuthUser } from "./AuthGate";

interface Props {
  google: boolean;
  onSignedIn: (user: AuthUser) => void;
}

type Mode = "signin" | "signup";

// The last email you signed in with, so signing back in after Sign out is one step.
// Only the email is remembered (never the password; your browser's password manager handles that).
const LAST_EMAIL = "jobmatch.lastEmail";
const lastEmail = () => { try { return localStorage.getItem(LAST_EMAIL) ?? ""; } catch { return ""; } };

export function LoginPage({ google, onSignedIn }: Props) {
  const [mode, setMode] = useState<Mode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(lastEmail);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Google sends you back to /login?error=... if something went wrong there.
  const [error, setError] = useState<string | null>(() => new URLSearchParams(window.location.search).get("error"));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(mode === "signin" ? "/api/auth/login" : "/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "signin" ? { email, password } : { name, email, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `Server returned ${res.status}`);
      try { localStorage.setItem(LAST_EMAIL, body.user.email); } catch { /* private mode: skip */ }
      onSignedIn(body.user);
    } catch (err) {
      setError(err instanceof Error && err.message !== "Failed to fetch" ? err.message : "Can't reach the server. Is it running? (cd server && npm run dev)");
    } finally {
      setBusy(false);
    }
  }

  function switchTo(next: Mode) {
    setMode(next);
    setError(null);
  }

  return (
    <main className="auth-page">
      <div className="auth-card">
        <div className="brand">
          <div className="brand-mark">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round">
              <circle cx="11" cy="11" r="6" />
              <path d="M20 20l-4.2-4.2" />
            </svg>
          </div>
          JobMatch
        </div>
        <h1>{mode === "signin" ? "Sign in" : "Create your account"}</h1>

        {google && (
          <>
            <a className="btn auth-google" href="/api/auth/google">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
                <path fill="#4285F4" d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.8-2.1 5.1-4.4 6.7v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.2z" />
                <path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9h-7.3v5.7C8.1 41.1 15.5 46 24 46z" />
                <path fill="#FBBC05" d="M11.8 28.3c-.4-1.3-.7-2.8-.7-4.3s.3-3 .7-4.3V14H4.5C3 17 2 20.4 2 24s1 7 2.5 10l7.3-5.7z" />
                <path fill="#EA4335" d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.5 2 8.1 6.9 4.5 14l7.3 5.7c1.7-5.2 6.5-9 12.2-9z" />
              </svg>
              Continue with Google
            </a>
            <div className="auth-or"><span>or</span></div>
          </>
        )}

        <form onSubmit={submit} className="auth-form">
          {mode === "signup" && (
            <label className="field">
              Name
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={100} />
            </label>
          )}
          <label className="field">
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus={!email} />
          </label>
          <label className="field">
            Password
            <input
              type="password"
              required
              minLength={mode === "signup" ? 8 : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signin" ? "current-password" : "new-password"}
              autoFocus={!!email && mode === "signin"}
            />
            {mode === "signup" && <span className="muted auth-hint">At least 8 characters.</span>}
          </label>
          {error && <p className="result blocked" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
          </button>
        </form>

        <p className="auth-switch">
          {mode === "signin" ? (
            <>New here? <button type="button" className="link-button" onClick={() => switchTo("signup")}>Create an account</button></>
          ) : (
            <>Already have an account? <button type="button" className="link-button" onClick={() => switchTo("signin")}>Sign in</button></>
          )}
        </p>
        <p className="auth-legal"><a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></p>
      </div>
    </main>
  );
}
