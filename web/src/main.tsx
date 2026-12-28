// Entry point: mounts <App /> into <div id="root"> in index.html.
// In the public demo build (VITE_DEMO=true), API requests are answered in the browser from sample data.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AuthGate } from "./components/AuthGate";
import { LegalPage } from "./components/LegalPage";
import "./styles.css";

const PUBLIC_PAGE = ({ "/privacy": "privacy", "/terms": "terms" } as const)[window.location.pathname as "/privacy" | "/terms"] ?? null;

function start() {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      {/* /privacy and /terms are public: no sign-in needed (Google's consent screen links to them). */}
      {PUBLIC_PAGE ? <LegalPage page={PUBLIC_PAGE} /> : <AuthGate>{(user, signOut) => <App user={user} onSignOut={signOut} />}</AuthGate>}
    </StrictMode>,
  );
}

if (import.meta.env.VITE_DEMO === "true") {
  // Loaded only in the demo build, so the real app doesn't carry the sample data.
  import("./demo/demoApi").then(({ installDemo }) => {
    installDemo();
    start();
  });
} else {
  start();
}
