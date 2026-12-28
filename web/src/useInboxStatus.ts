// Asks the server every minute (while this tab is visible) how many unread job emails you have.
// The server checks Gmail in the background; this only reads the result, so it's very cheap.
import { useEffect, useState } from "react";
import { fetchInboxStatus } from "./api";

export interface InboxStatus { unread: number; lastSyncAt: string | null; latestId: number | null }

export function useInboxStatus(everyMs = 60_000): InboxStatus | null {
  const [status, setStatus] = useState<InboxStatus | null>(null);
  useEffect(() => {
    let stopped = false;
    const check = () => {
      if (document.visibilityState !== "visible") return;
      fetchInboxStatus().then((s) => { if (!stopped) setStatus(s); }).catch(() => {});
    };
    check();
    const timer = setInterval(check, everyMs);
    document.addEventListener("visibilitychange", check); // coming back to the tab: check right away
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [everyMs]);
  return status;
}
