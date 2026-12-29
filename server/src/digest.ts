// Daily "new matches" email: each morning (your hour, your time zone), the strong and good matches
// posted since the last email, best first. Only when there's something new; never jobs you applied to.
// Sent with Resend (https://resend.com), because JobMatch's Gmail access is read-only.
import type pg from "pg";
import type { Match } from "./matches.js";

export interface DigestSettings {
  enabled: boolean;
  hour: number;     // 0-23, in timeZone
  timeZone: string; // e.g. "America/Los_Angeles"
  sentAt: string | null;
}

export interface DigestUser {
  id: number;
  email: string;
  name: string;
  filters: unknown;
  hour: number;
  timeZone: string;
  sentAt: Date | null;
}

export interface DigestStore {
  get(userId: number): Promise<DigestSettings>;
  save(userId: number, s: Pick<DigestSettings, "enabled" | "hour" | "timeZone">): Promise<void>;
  enabledUsers(): Promise<DigestUser[]>;
  markSent(userId: number, at: Date): Promise<void>;
}

export function pgDigestStore(pool: pg.Pool): DigestStore {
  return {
    async get(userId) {
      const { rows } = await pool.query("SELECT digest_enabled, digest_hour, digest_tz, digest_sent_at FROM user_settings WHERE user_id = $1", [userId]);
      const r = rows[0];
      return { enabled: !!r?.digest_enabled, hour: r?.digest_hour ?? 8, timeZone: r?.digest_tz ?? "America/Los_Angeles", sentAt: r?.digest_sent_at ? new Date(r.digest_sent_at).toISOString() : null };
    },
    async save(userId, s) {
      await pool.query(
        `INSERT INTO user_settings (user_id, digest_enabled, digest_hour, digest_tz) VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id) DO UPDATE SET digest_enabled = $2, digest_hour = $3, digest_tz = $4`,
        [userId, s.enabled, s.hour, s.timeZone],
      );
    },
    async enabledUsers() {
      const { rows } = await pool.query(
        `SELECT u.id, u.email, u.name, s.filters, s.digest_hour, s.digest_tz, s.digest_sent_at
         FROM user_settings s JOIN users u ON u.id = s.user_id WHERE s.digest_enabled`,
      );
      return rows.map((r) => ({ id: Number(r.id), email: r.email, name: r.name, filters: r.filters, hour: r.digest_hour, timeZone: r.digest_tz, sentAt: r.digest_sent_at ? new Date(r.digest_sent_at) : null }));
    },
    async markSent(userId, at) {
      await pool.query("UPDATE user_settings SET digest_sent_at = $2 WHERE user_id = $1", [userId, at]);
    },
  };
}

export const isTimeZone = (tz: unknown): tz is string => {
  if (typeof tz !== "string" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

// The hour it is now in that time zone (0-23).
export function localHour(now: Date, timeZone: string): number {
  const h = new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(now);
  return Number(h) % 24;
}

// Due: it's your hour where you live, and the last email was more than 20 hours ago.
export function isDue(u: Pick<DigestUser, "hour" | "timeZone" | "sentAt">, now: Date): boolean {
  if (localHour(now, u.timeZone) !== u.hour) return false;
  return !u.sentAt || now.getTime() - u.sentAt.getTime() > 20 * 3_600_000;
}

const MAX_JOBS = 15;

// New since `since`, strong or good fit (when scored), best first.
export function pickNew(matches: Match[], since: Date): Match[] {
  return matches
    .filter((m) => m.postedAt && new Date(m.postedAt).getTime() >= since.getTime())
    .filter((m) => !m.fit || m.fit === "strong" || m.fit === "good")
    .sort((a, b) => (a.fit === b.fit ? 0 : a.fit === "strong" ? -1 : b.fit === "strong" ? 1 : 0) || (b.score ?? 0) - (a.score ?? 0))
    .slice(0, MAX_JOBS);
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const FIT = { strong: "Strong match", good: "Good match", possible: "Possible match" } as const;

export function renderDigest(opts: { name: string; jobs: Match[]; more: number; appUrl: string }): { subject: string; html: string; text: string } {
  const { jobs, appUrl } = opts;
  const first = opts.name.split(" ")[0] || "there";
  const subject = jobs.length
    ? `${jobs.length}${opts.more ? "+" : ""} new job match${jobs.length === 1 && !opts.more ? "" : "es"}: ${jobs[0].title} at ${jobs[0].company}${jobs.length > 1 ? " and more" : ""}`
    : "No new job matches today";
  const link = (m: Match) => `${appUrl}/jobs/${encodeURIComponent(m.id)}`;
  const rows = jobs.map((m) => `
    <tr><td style="padding:12px 0;border-bottom:1px solid #eaeef2">
      <a href="${esc(link(m))}" style="font-size:16px;font-weight:600;color:#1f2328;text-decoration:none">${esc(m.title)}</a><br>
      <span style="color:#57606a">${esc(m.company)} · ${esc(m.location || "Location not listed")}</span><br>
      ${m.fit ? `<span style="display:inline-block;margin-top:6px;padding:2px 10px;border-radius:999px;font-size:12px;background:${m.fit === "strong" ? "#dafbe1;color:#1a7f37" : "#ddf4ff;color:#0969da"}">${FIT[m.fit]}</span>` : ""}
    </td></tr>`).join("");
  const html = `<!doctype html><html><body style="margin:0;background:#f6f8fa;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:24px">
    <div style="background:#fff;border:1px solid #d0d7de;border-radius:12px;padding:24px">
      <h1 style="margin:0 0 4px;font-size:20px;color:#1f2328">Hi ${esc(first)}, ${jobs.length ? "here are your new matches" : "nothing new today"}</h1>
      <p style="margin:0 0 12px;color:#57606a">${jobs.length ? "Posted since your last email, best fit first. Apply early: new postings get the most attention." : "No new strong or good matches were posted since your last email."}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>
      ${opts.more ? `<p style="color:#57606a">And ${opts.more} more on JobMatch.</p>` : ""}
      <p style="margin:20px 0 0"><a href="${esc(appUrl)}" style="display:inline-block;background:#3451b2;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none">Open JobMatch</a></p>
    </div>
    <p style="color:#8c959f;font-size:12px;text-align:center">You get this because you turned on the daily email in JobMatch (Profile). Turn it off there anytime.</p>
  </div></body></html>`;
  const text = [
    `Hi ${first}, ${jobs.length ? "here are your new matches:" : "no new strong or good matches today."}`,
    "",
    ...jobs.map((m) => `- ${m.title}, ${m.company} (${m.location || "location not listed"})${m.fit ? ` [${FIT[m.fit]}]` : ""}\n  ${link(m)}`),
    opts.more ? `\nAnd ${opts.more} more on JobMatch.` : "",
    "",
    `Open JobMatch: ${appUrl}`,
    "Turn this email off in JobMatch > Profile.",
  ].join("\n");
  return { subject, html, text };
}

export type SendEmail = (msg: { to: string; subject: string; html: string; text: string }) => Promise<void>;

// Resend's API. RESEND_API_KEY turns the feature on. DIGEST_FROM: a sender on a domain you verified
// with Resend; without one, Resend's test sender can only email the address you signed up to Resend with.
export function resendSender(apiKey: string, from = process.env.DIGEST_FROM || "JobMatch <onboarding@resend.dev>", fetchFn: typeof fetch = fetch): SendEmail {
  return async (msg) => {
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(`Email not sent (${res.status}${body.message ? `: ${body.message}` : ""})`);
    }
  };
}
