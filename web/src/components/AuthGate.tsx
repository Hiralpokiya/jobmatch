// Shows the sign-in page until you're signed in, then the app.
// The session lives in an HttpOnly cookie the browser sends by itself, so this page never sees the token:
// it only asks the server "who am I?" (GET /api/auth/me).
import { useEffect, useState, type ReactNode } from "react";
import { LoginPage } from "./LoginPage";

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  hasPassword: boolean;
  hasGoogle: boolean;
}

interface Props {
  children: (user: AuthUser, signOut: () => Promise<void>) => ReactNode;
}

export function AuthGate({ children }: Props) {
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined); // undefined = still checking
  const [google, setGoogle] = useState(false);
  const [waking, setWaking] = useState(false);
  const [down, setDown] = useState<string | null>(null); // the server answered with an error (e.g. its database is paused)
  const [tries, setTries] = useState(0);

  useEffect(() => {
    // Ask "who am I?" until the server really answers. While it's waking up or restarting (free hosting),
    // it answers 502/503 or not at all: that must not look like "signed out" (and hide Continue with Google).
    let stopped = false;
    (async () => {
      for (let attempt = 0; attempt < 30 && !stopped; attempt++) {
        try {
          const r = await fetch("/api/auth/me", { cache: "no-store" });
          if (r.ok) {
            const body = await r.json();
            if (stopped) return;
            setDown(null);
            setGoogle(!!body.google);
            setUser(body.user ?? null);
            return;
          }
          // Waking up / restarting: 502, 503, 504. Anything else is a real error: say so instead of waiting.
          if (![502, 503, 504].includes(r.status)) {
            const body = await r.json().catch(() => ({}));
            if (!stopped) setDown(typeof body.error === "string" ? body.error : `The server answered ${r.status}.`);
            return;
          }
        } catch {
          // no answer yet
        }
        if (attempt === 0) setWaking(true);
        await new Promise((res) => setTimeout(res, Math.min(2000 + attempt * 500, 5000)));
      }
      if (!stopped) setUser(null); // gave up after about 2 minutes: show sign-in anyway
    })();

    // If the session ends while you're using the app (expired, or signed out in another tab),
    // the next API call gets 401: go back to the sign-in page instead of showing errors.
    const realFetch = window.fetch;
    window.fetch = async (input, init) => {
      const res = await realFetch(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
      if (res.status === 401 && url.startsWith("/api/") && !url.startsWith("/api/auth/")) setUser(null);
      return res;
    };
    return () => {
      stopped = true;
      window.fetch = realFetch;
    };
  }, [tries]);

  function signedIn(u: AuthUser) {
    if (window.location.pathname === "/login") window.history.replaceState(null, "", "/");
    setUser(u);
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.history.replaceState(null, "", "/");
    setUser(null);
  }

  if (down) {
    return (
      <div className="auth-loading" role="alert">
        <div className="auth-down">
          <b>JobMatch can't reach its database right now.</b>
          <span className="muted">{down}</span>
          <button type="button" className="btn" onClick={() => { setDown(null); setWaking(false); setTries((n) => n + 1); }}>Try again</button>
        </div>
      </div>
    );
  }
  if (user === undefined) return <div className="auth-loading" aria-busy="true">{waking ? "Waking up JobMatch… (up to a minute)" : "Loading…"}</div>;
  if (!user) return <LoginPage google={google} onSignedIn={signedIn} />;
  return <>{children(user, signOut)}</>;
}
