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

  useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((body) => {
        setUser(body.user ?? null);
        setGoogle(!!body.google);
      })
      .catch(() => setUser(null));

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
      window.fetch = realFetch;
    };
  }, []);

  function signedIn(u: AuthUser) {
    if (window.location.pathname === "/login") window.history.replaceState(null, "", "/");
    setUser(u);
  }

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.history.replaceState(null, "", "/");
    setUser(null);
  }

  if (user === undefined) return <div className="auth-loading" aria-busy="true">Loading…</div>;
  if (!user) return <LoginPage google={google} onSignedIn={signedIn} />;
  return <>{children(user, signOut)}</>;
}
