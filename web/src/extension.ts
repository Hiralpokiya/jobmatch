// Talks to the JobMatch Chrome extension (its bridge.js runs on this site).
// The page posts a message; the extension answers with the same id. Nothing here works without it.
import type { Match } from "./types";

export interface ExtensionReply {
  ok: boolean;
  error?: string;
  needsSetup?: boolean; // installed, but "Fill applications JobMatch opens" is off
  autoFill?: boolean;
  autoSubmit?: boolean; // this extension can auto-apply (0.7+)
  version?: string;
  state?: AutoState | null;
}

// Auto-apply progress, kept by the extension.
export interface AutoItem {
  job: { id: string; url: string; title: string; company: string };
  status: "waiting" | "filling" | "countdown" | "submitting" | "submitted" | "needs" | "stopped";
  reasons: string[];
  tabId: number | null;
  until: number | null; // countdown end (ms)
}
export interface AutoState { allowAI: boolean; running: boolean; stop: boolean; items: AutoItem[] }

export const extensionInstalled = () => !!document.documentElement.dataset.jobmatchExtension;

type Ask = "status" | "apply" | "autoStart" | "autoStatus" | "autoCancel" | "autoStop" | "autoOpen" | "autoClear";
function ask(type: Ask, jobs?: unknown[], extra: Record<string, unknown> = {}): Promise<ExtensionReply> {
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
    window.postMessage({ source: "jobmatch-app", id, type, jobs, ...extra }, window.location.origin);
  });
}

export const extensionStatus = () => ask("status");

// The address to apply at: the first city's posting, else the job's own link.
// The company's own link when known (Adzuna links lead through Adzuna first), else the posting's link.
export const applyUrl = (m: Match) => m.directUrl ?? m.postings?.[0]?.url ?? m.url;

// Opens the jobs one after another in new tabs; the extension fills each and shows its bar.
export function applyWithExtension(matches: Match[]) {
  return ask("apply", matches.map((m) => ({ id: m.id, url: applyUrl(m), title: m.title, company: m.company })));
}

// Guarded auto-apply (see extension/autosubmit.js).
const asJobs = (matches: Match[]) => matches.map((m) => ({ id: m.id, url: applyUrl(m), title: m.title, company: m.company }));
export const autoStart = (matches: Match[], allowAI: boolean) => ask("autoStart", asJobs(matches), { allowAI });
export const autoStatus = () => ask("autoStatus");
export const autoCancel = (index: number) => ask("autoCancel", undefined, { index });
export const autoStop = () => ask("autoStop");
export const autoOpen = (index: number) => ask("autoOpen", undefined, { index });
export const autoClear = () => ask("autoClear");

// Same rule as the extension (queue.js): only company application forms can be auto-applied.
export function autoApplicable(url: string): boolean {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return /^(boards|job-boards)\.greenhouse\.io$/.test(host) || ["jobs.lever.co", "jobs.ashbyhq.com", "apply.workable.com"].includes(host) || u.searchParams.has("gh_jid");
  } catch {
    return false;
  }
}
