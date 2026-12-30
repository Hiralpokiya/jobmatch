// Talks to the JobMatch Chrome extension (its bridge.js runs on this site).
// The page posts a message; the extension answers with the same id. Nothing here works without it.
import type { Match } from "./types";

export interface ExtensionReply {
  ok: boolean;
  error?: string;
  needsSetup?: boolean; // installed, but "Fill applications JobMatch opens" is off
  autoFill?: boolean;
  version?: string;
}

export const extensionInstalled = () => !!document.documentElement.dataset.jobmatchExtension;

type Ask = "status" | "apply";
function ask(type: Ask, jobs?: unknown[]): Promise<ExtensionReply> {
  if (!extensionInstalled()) return Promise.resolve({ ok: false, error: "not installed" });
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      window.removeEventListener("message", onReply);
      resolve({ ok: false, error: "The extension didn't answer. Reload this page and try again." });
    }, 5000);
    function onReply(event: MessageEvent) {
      const m = event.data;
      if (event.source !== window || !m || m.source !== "jobmatch-ext" || m.id !== id) return;
      clearTimeout(timer);
      window.removeEventListener("message", onReply);
      resolve(m as ExtensionReply);
    }
    window.addEventListener("message", onReply);
    window.postMessage({ source: "jobmatch-app", id, type, jobs }, window.location.origin);
  });
}

export const extensionStatus = () => ask("status");

// The company's own link when known (Adzuna links lead through Adzuna first), else the posting's link.
export const applyUrl = (m: Match) => m.directUrl ?? m.postings?.[0]?.url ?? m.url;

// Opens the jobs one after another in new tabs; the extension fills each and shows its bar.
export function applyWithExtension(matches: Match[]) {
  return ask("apply", matches.map((m) => ({ id: m.id, url: applyUrl(m), title: m.title, company: m.company })));
}
