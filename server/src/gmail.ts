// Gmail (read-only). Connecting is an OAuth flow like "Continue with Google", but asks for
// the gmail.readonly permission and "offline" access, so Google gives us a refresh token we can
// use later to read new mail without asking again. JobMatch can never send, change or delete mail.
//
// For the Inbox list we fetch only From, Subject, Date and Gmail's short snippet ("metadata").
// The full message is fetched only when you open an email in JobMatch, shown to you, and never stored.
import type { GoogleConfig } from "./google.js";

export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

export function gmailRedirectUri(config: GoogleConfig, env = process.env): string {
  return env.GOOGLE_GMAIL_REDIRECT_URI ?? config.redirectUri.replace(/\/api\/auth\/google\/callback$/, "/api/gmail/callback");
}

export function gmailAuthUrl(config: GoogleConfig, state: string, loginHint?: string): string {
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: gmailRedirectUri(config),
    response_type: "code",
    scope: `openid email ${GMAIL_SCOPE}`,
    access_type: "offline", // -> refresh token
    prompt: "consent",      // Google only returns a refresh token when consent is shown
    include_granted_scopes: "true",
    state,
  });
  if (loginHint) params.set("login_hint", loginHint);
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

export interface GmailTokens {
  refreshToken: string;
  email: string;
  scope: string;
}

async function tokenRequest(body: Record<string, string>, fetchFn: typeof fetch) {
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, string>;
  if (!res.ok) {
    // invalid_grant = the person removed JobMatch's access in their Google account.
    throw new GmailError(json.error === "invalid_grant" ? "Gmail access was removed. Connect Gmail again." : `Google returned ${res.status}`, json.error === "invalid_grant");
  }
  return json;
}

export class GmailError extends Error {
  constructor(message: string, readonly revoked = false) {
    super(message);
  }
}

export async function gmailTokensFromCode(config: GoogleConfig, code: string, fetchFn: typeof fetch = fetch): Promise<GmailTokens> {
  const t = await tokenRequest({ code, client_id: config.clientId, client_secret: config.clientSecret, redirect_uri: gmailRedirectUri(config), grant_type: "authorization_code" }, fetchFn);
  if (!t.refresh_token) throw new GmailError("Google didn't return offline access. Remove JobMatch in your Google account's third-party access, then connect again.");
  if (!(t.scope ?? "").split(" ").includes(GMAIL_SCOPE)) throw new GmailError("Please tick the box to let JobMatch view your email, then try again.");
  const info = await fetchFn("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${t.access_token}` }, signal: AbortSignal.timeout(15_000) });
  const { email } = (await info.json().catch(() => ({}))) as { email?: string };
  return { refreshToken: t.refresh_token, email: (email ?? "").toLowerCase(), scope: t.scope };
}

export async function accessTokenFor(config: GoogleConfig, refreshToken: string, fetchFn: typeof fetch = fetch): Promise<string> {
  const t = await tokenRequest({ refresh_token: refreshToken, client_id: config.clientId, client_secret: config.clientSecret, grant_type: "refresh_token" }, fetchFn);
  return t.access_token;
}

// Tells Google to cancel the access (used by Disconnect). Best effort.
export async function revokeToken(token: string, fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: "POST", signal: AbortSignal.timeout(10_000) }).catch(() => {});
}

export interface GmailMessage {
  id: string;
  threadId: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  snippet: string;
  receivedAt: Date;
}

// Step 1 of keeping personal mail out: ask Gmail only for emails that look like a job search
// (job phrases, or sent by hiring systems and job boards), from the last 60 days. Gmail does this
// search on its side, so other emails are never downloaded at all. Rules and AI then check each one again.
export const JOB_QUERY = [
  "newer_than:60d -in:chats -in:spam -in:trash",
  "{",
  '"your application" "thank you for applying" "thanks for applying" "application received" "application submitted"',
  '"your candidacy" interview recruiter recruiting "talent acquisition" "coding challenge" "online assessment"',
  '"offer letter" "job offer" "job alert" "jobs for you" "new jobs" "continue to apply" "complete your application"',
  "from:greenhouse.io from:greenhouse-mail.io from:lever.co from:ashbyhq.com from:myworkday.com from:myworkdayjobs.com",
  "from:smartrecruiters.com from:workablemail.com from:icims.com from:jobvite.com from:bamboohr.com from:taleo.net",
  "from:linkedin.com from:indeed.com from:glassdoor.com from:ziprecruiter.com from:wellfound.com from:dice.com",
  "from:hackerrank.com from:codesignal.com from:codility.com from:hirevue.com",
  "}",
].join(" ");

// "Robinhood Recruiting <no-reply@greenhouse.io>" -> name + address
export function parseFrom(header: string): { name: string; email: string } {
  const m = header.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  if (m) return { name: m[1].trim() || m[2], email: m[2].trim().toLowerCase() };
  return { name: header.trim(), email: header.trim().toLowerCase() };
}

// Decodes &amp; &#39; etc. in Gmail snippets.
const unescape = (s: string) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

// One opened email, ready to show.
export interface FullMessage {
  from: string;
  to: string;
  date: string;
  subject: string;
  html: string | null;  // the HTML version, if the email has one
  text: string | null;  // the plain-text version
  attachments: string[]; // file names (not downloaded)
}

interface Part {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; size?: number; attachmentId?: string };
  parts?: Part[];
}

// Gmail sends bodies as base64url; charset is almost always UTF-8 for job emails.
const decode = (data: string) => Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
const MAX_BODY = 1_000_000; // 1 MB of HTML is plenty; giant newsletters get cut

// Walks the MIME tree: the first text/html and text/plain parts, and attachment names.
export function readMessage(payload: Part): Pick<FullMessage, "html" | "text" | "attachments"> {
  let html: string | null = null;
  let text: string | null = null;
  const attachments: string[] = [];
  const walk = (p: Part) => {
    if (p.filename && (p.body?.attachmentId || p.body?.size)) attachments.push(p.filename);
    else if (p.mimeType === "text/html" && p.body?.data && html === null) html = decode(p.body.data).slice(0, MAX_BODY);
    else if (p.mimeType === "text/plain" && p.body?.data && text === null) text = decode(p.body.data).slice(0, MAX_BODY);
    p.parts?.forEach(walk);
  };
  walk(payload);
  return { html, text, attachments };
}

export function gmailClient(accessToken: string, fetchFn: typeof fetch = fetch) {
  const get = async (path: string) => {
    const res = await fetchFn(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) });
    if (res.status === 403) throw new GmailError("Gmail API access denied. Is the Gmail API enabled in your Google Cloud project?");
    if (!res.ok) throw new GmailError(`Gmail returned ${res.status}`);
    return res.json() as Promise<any>;
  };
  return {
    async listIds(max = 100): Promise<string[]> {
      const body = await get(`messages?maxResults=${max}&q=${encodeURIComponent(JOB_QUERY)}`);
      return (body.messages ?? []).map((m: { id: string }) => m.id);
    },
    async full(id: string): Promise<FullMessage> {
      const m = await get(`messages/${id}?format=full`);
      const header = (name: string) => m.payload?.headers?.find((h: { name: string }) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
      return { from: header("From"), to: header("To"), date: header("Date"), subject: header("Subject"), ...readMessage(m.payload ?? {}) };
    },
    async message(id: string): Promise<GmailMessage> {
      const m = await get(`messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
      const header = (name: string) => m.payload?.headers?.find((h: { name: string }) => h.name.toLowerCase() === name.toLowerCase())?.value ?? "";
      const from = parseFrom(header("From"));
      return {
        id: m.id, threadId: m.threadId, fromName: from.name, fromEmail: from.email,
        subject: header("Subject").slice(0, 500), snippet: unescape(m.snippet ?? "").slice(0, 500),
        receivedAt: new Date(Number(m.internalDate)),
      };
    },
  };
}
