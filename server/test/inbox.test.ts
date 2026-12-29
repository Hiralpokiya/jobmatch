import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { classifyByRules, companyCandidates, looksJobRelated, matchApplication, statusAfterEmail, type EmailHead } from "../src/emailRules.js";
import { JOB_QUERY, parseFrom } from "../src/gmail.js";
import { keyFromSecret, secretBox } from "../src/secretBox.js";
import { classifyWithAI, syncInbox, type InboxEmail, type InboxStore, type NewEmail } from "../src/inbox.js";
import type { Application, ApplicationsStore, Status } from "../src/applications.js";
import { createApp } from "../src/server.js";
import { testDeps } from "./helpers.js";

const head = (subject: string, snippet = "", fromName = "Acme Recruiting", fromEmail = "no-reply@greenhouse.io"): EmailHead => ({ subject, snippet, fromName, fromEmail });

describe("sorting rules", () => {
  it.each([
    ["Thank you for applying to Stripe", "", "applied"],
    ["Your application to Robinhood", "Unfortunately, we have decided to move forward with other candidates", "rejection"],
    ["Interview invitation: Software Engineer", "", "interview"],
    ["Next steps", "We'd like to schedule a call to learn more", "interview"],
    ["Complete your HackerRank assessment", "", "assessment"],
    ["Your offer letter", "We are pleased to extend an offer", "offer"],
    ["Continue to apply for the job Junior Software Engineer", "", "reminder"],
    ["Verify your email address", "Your verification code is 123456", "verification"],
    ["30 new jobs for software engineer", "", "job_alert"],
    ["Quick question", "I came across your profile and wanted to reach out about a role", "recruiter"],
  ])("%s -> %s", (subject, snippet, expected) => {
    expect(classifyByRules(head(subject, snippet))).toBe(expected);
  });

  it.each([
    ["Reminder: your dentist appointment tomorrow", "", "Smile Dental", "office@smiledental.com"],
    ["Verify your email address", "Your verification code is 123456", "Chase", "no-reply@chase.com"],
    ["Apply now for 0% APR", "Limited time card offer", "Capital One", "offers@capitalone.com"],
    ["Don't forget your cart", "Items are waiting", "Target", "deals@target.com"],
    ["Friendly reminder: Get 50% OFF menu-priced pizzas", "The clock is ticking. Get 50% off while you can!", "Domino's Pizza", "dominos@e-offers.dominos.com"],
    ["We'd love to schedule a call", "about your home insurance quote", "Geico", "sales@geico.com"],
  ])("keeps personal mail out: %s", (subject, snippet, fromName, fromEmail) => {
    expect(classifyByRules(head(subject, snippet, fromName, fromEmail))).toBeNull();
    expect(looksJobRelated(head(subject, snippet, fromName, fromEmail))).toBe(false);
  });

  it("returns null when unsure (those go to AI)", () => {
    expect(classifyByRules(head("Following up", "Hi Hiral, checking in about last week"))).toBeNull();
  });

  it("knows job-alert senders", () => {
    expect(classifyByRules(head("Software Engineer at Ramp and more", "", "LinkedIn", "jobalerts-noreply@linkedin.com"))).toBe("job_alert");
  });
});

describe("which company and application an email is about", () => {
  it("reads the company from the sender name, subject or domain", () => {
    expect(companyCandidates(head("Update", "", "Robinhood Recruiting"))).toContain("Robinhood");
    expect(companyCandidates(head("Thank you for applying to Stripe", "", "Greenhouse", "no-reply@greenhouse.io"))).toContain("Stripe");
    expect(companyCandidates(head("Hello", "", "Careers", "careers@figma.com"))).toContain("figma");
    expect(companyCandidates(head("Hello", "", "Careers", "x@myworkday.com"))).not.toContain("myworkday");
  });

  const app = (id: number, company: string, title: string, status: Status, createdAt = "2026-12-01T00:00:00Z"): Application => ({
    id, company, title, url: `https://x/${id}`, source: null, externalId: null, status, referralContact: null, notes: null, appliedAt: null, createdAt, updatedAt: createdAt, resume: null,
  });

  it("matches the tracked job, preferring the one whose title is in the email", () => {
    const apps = [app(1, "Robinhood", "Software Engineer", "applied"), app(2, "Robinhood, Inc.", "Software Engineer, Developer Infrastructure", "applied")];
    const e = head("Your application for Software Engineer, Developer Infrastructure", "", "Robinhood Recruiting");
    expect(matchApplication(e, new Date("2026-12-20"), apps)?.id).toBe(2);
  });

  it("ignores emails from before you saved the job", () => {
    const apps = [app(1, "Stripe", "SWE", "applied", "2026-12-20T00:00:00Z")];
    expect(matchApplication(head("Thank you for applying to Stripe"), new Date("2026-11-01"), apps)).toBeNull();
  });

  it("moves statuses forward only, and never reopens a rejection", () => {
    expect(statusAfterEmail("rejection", "applied")).toBe("rejected");
    expect(statusAfterEmail("interview", "applied")).toBe("interview");
    expect(statusAfterEmail("assessment", "saved")).toBe("interview");
    expect(statusAfterEmail("applied", "saved")).toBe("applied");
    expect(statusAfterEmail("applied", "interview")).toBeNull();   // no going back
    expect(statusAfterEmail("interview", "rejected")).toBeNull();  // no reopening
    expect(statusAfterEmail("rejection", "offer")).toBeNull();     // offers are never touched
    expect(statusAfterEmail("job_alert", "applied")).toBeNull();
  });

  it("asks Gmail only for job-search emails, without broad words like offer or position", () => {
    expect(JOB_QUERY).toContain("from:greenhouse.io");
    expect(JOB_QUERY).toContain('"your application"');
    expect(JOB_QUERY).not.toMatch(/\s(offer|position|role|hiring|candidate|unfortunately)\s/);
  });

  it("parses From headers", () => {
    expect(parseFrom('"Robinhood Recruiting" <no-reply@greenhouse.io>')).toEqual({ name: "Robinhood Recruiting", email: "no-reply@greenhouse.io" });
    expect(parseFrom("jobs@ramp.com")).toEqual({ name: "jobs@ramp.com", email: "jobs@ramp.com" });
  });
});

describe("token encryption", () => {
  it("round-trips, uses a new IV each time, and detects tampering", () => {
    const box = secretBox(randomBytes(32));
    const a = box.seal("1//refresh-token"), b = box.seal("1//refresh-token");
    expect(a).not.toBe(b);
    expect(a).not.toContain("refresh-token");
    expect(box.open(a)).toBe("1//refresh-token");
    const parts = a.split("."); parts[3] = Buffer.from("x" + Buffer.from(parts[3], "base64").toString()).toString("base64");
    expect(() => box.open(parts.join("."))).toThrow();
    expect(() => secretBox(randomBytes(32)).open(a)).toThrow(); // wrong key
  });
});

describe("encryption key from a host-generated secret", () => {
  it("accepts 64 hex as-is and hashes anything else to 32 bytes", () => {
    const hex = randomBytes(32).toString("hex");
    expect(keyFromSecret(hex).equals(Buffer.from(hex, "hex"))).toBe(true);
    expect(keyFromSecret("Render-made-SECRET+/=")).toHaveLength(32);
    expect(keyFromSecret("same").equals(keyFromSecret("same"))).toBe(true);
  });
});

describe("AI sorting", () => {
  it("maps labels and drops non-job emails", async () => {
    const chat = async () => JSON.stringify({ labels: ["interview", "not_job", "other_job", "banana"] });
    expect(await classifyWithAI([head("a"), head("b"), head("c"), head("d")], chat)).toEqual(["interview", "ignored", "other", "other"]);
  });
  it("falls back to other when the reply isn't JSON", async () => {
    expect(await classifyWithAI([head("a")], async () => "sorry")).toEqual(["other"]);
  });
});

// ---- sync with a fake Gmail ----

function memoryInbox(sealed: string | null): InboxStore & { rows: (NewEmail & { id: number; isRead: boolean })[] } {
  let account = sealed ? { email: "me@gmail.com", sealedToken: sealed, lastSyncAt: null as string | null } : null;
  const rows: (NewEmail & { id: number; isRead: boolean })[] = [];
  const checked = new Set<number>();
  const view = (r: (typeof rows)[number]): InboxEmail => ({ ...r, receivedAt: r.receivedAt.toISOString(), application: r.applicationId ? { id: r.applicationId, company: "", title: "", status: "applied" } : null });
  return {
    rows,
    async account() { return account; },
    async status() {
      const visible = rows.filter((r) => r.category !== "ignored");
      return { unread: visible.filter((r) => !r.isRead).length, lastSyncAt: account?.lastSyncAt ?? null, latestId: visible.length ? Math.max(...visible.map((r) => r.id)) : null };
    },
    async saveAccount(email, s) { account = { email, sealedToken: s, lastSyncAt: null }; },
    async deleteAccount() { account = null; rows.length = 0; },
    async markSynced() { if (account) account.lastSyncAt = new Date().toISOString(); },
    async knownIds(ids) { return new Set(rows.filter((r) => ids.includes(r.gmailId)).map((r) => r.gmailId)); },
    async insert(e) { e.forEach((x) => rows.push({ ...x, id: rows.length + 1, isRead: false })); },
    async list() { return rows.filter((r) => r.category !== "ignored").map(view); },
    async get(id) { const r = rows.find((x) => x.id === id); return r ? view(r) : null; },
    async markRead(id) { const r = rows.find((x) => x.id === id); if (r) r.isRead = true; },
    async markAllRead() { rows.forEach((r) => (r.isRead = true)); },
    async clearChange(id) { const r = rows.find((x) => x.id === id); if (r) r.statusChange = null; },
    async hide(ids) { rows.forEach((r) => { if (ids.includes(r.id)) r.category = "ignored"; }); },
    async toRecheck(limit) { return rows.filter((r) => r.category === "applied" && !checked.has(r.id)).slice(0, limit).map(view); },
    async markBodyChecked(ids) { ids.forEach((id) => checked.add(id)); },
    async recategorize(id, category, applicationId, change) {
      const r = rows.find((x) => x.id === id)!;
      r.category = category;
      r.applicationId = applicationId ?? r.applicationId;
      if (change) r.statusChange = change;
    },
  };
}

function memoryApps(apps: Application[]): ApplicationsStore {
  return {
    async list() { return apps; },
    async create() { throw new Error("unused"); },
    async updateStatus(id, status) { const a = apps.find((x) => x.id === id); if (!a) return null; a.status = status; return { ...a }; },
    async attachResume() { return null; },
  };
}

const MESSAGES: Record<string, { from: string; subject: string; snippet: string; date: string }> = {
  m1: { from: '"Robinhood Recruiting" <no-reply@greenhouse.io>', subject: "Thank you for applying to Robinhood", snippet: "We received your application", date: "2026-12-20T10:00:00Z" },
  m2: { from: '"Robinhood Recruiting" <no-reply@greenhouse.io>', subject: "Update on your application", snippet: "Unfortunately we will not be moving forward", date: "2026-12-26T10:00:00Z" },
  m3: { from: "Priya <priya@example.com>", subject: "Following up", snippet: "Hi! Checking in", date: "2026-12-26T11:00:00Z" },
  m5: { from: "Sam <sam@startup.io>", subject: "Following up on our chat", snippet: "Great talking about the role yesterday", date: "2026-12-26T12:00:00Z" },
  m4: { from: '"Stripe" <careers@stripe.com>', subject: "Interview invitation", snippet: "We'd love to schedule a call", date: "2026-12-27T09:00:00Z" },
};

function fakeGoogle(opts: { revoked?: boolean } = {}) {
  const calls: string[] = [];
  const fn = (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push(url);
    if (url.includes("oauth2.googleapis.com/token")) {
      return opts.revoked ? new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 }) : new Response(JSON.stringify({ access_token: "access" }));
    }
    if (url.includes("/messages?")) return new Response(JSON.stringify({ messages: Object.keys(MESSAGES).map((id) => ({ id })) }));
    const m = url.match(/\/messages\/(\w+)\?/);
    if (m) {
      const x = MESSAGES[m[1]];
      return new Response(JSON.stringify({ id: m[1], threadId: `t-${m[1]}`, snippet: x.snippet, internalDate: String(Date.parse(x.date)), payload: { headers: [{ name: "From", value: x.from }, { name: "Subject", value: x.subject }] } }));
    }
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return { fn, calls };
}

const GOOGLE = { clientId: "cid", clientSecret: "secret", redirectUri: "http://localhost:5173/api/auth/google/callback" };

describe("syncInbox", () => {
  const appsFixture = (): Application[] => [
    { id: 1, company: "Robinhood", title: "Software Engineer", url: "https://x/1", source: null, externalId: null, status: "applied", referralContact: null, notes: null, appliedAt: null, createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z", resume: null },
    { id: 2, company: "Stripe", title: "SWE", url: "https://x/2", source: null, externalId: null, status: "applied", referralContact: null, notes: null, appliedAt: null, createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z", resume: null },
  ];

  it("sorts new emails, moves applications, and uses AI once for the unsure ones", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(box.seal("refresh"));
    const apps = appsFixture();
    let aiCalls = 0;
    const { fn, calls } = fakeGoogle();
    const result = await syncInbox({
      inbox, applications: memoryApps(apps), google: GOOGLE, box, fetchFn: fn,
      chat: async () => { aiCalls++; return JSON.stringify({ labels: ["not_job"] }); },
      allowAI: async () => true,
    });
    expect(result.added).toBe(3);               // m3 personal (dropped by rules), m5 unsure -> AI said not_job
    expect(aiCalls).toBe(1);
    expect(inbox.rows.find((r) => r.gmailId === "m3")?.category).toBe("ignored");
    expect(apps.find((a) => a.id === 1)!.status).toBe("rejected");  // applied -> (confirmation, no change) -> rejected
    expect(apps.find((a) => a.id === 2)!.status).toBe("interview");
    expect(result.moved.map((m) => `${m.company}:${m.from}->${m.to}`)).toEqual(["Robinhood:applied->rejected", "Stripe:applied->interview"]);
    // full text only for the "thank you for applying" email (m1), to look for a hidden rejection
    expect(calls.filter((u) => u.includes("format=full")).map((u) => u.match(/messages\/(\w+)/)![1])).toEqual(["m1"]);
    expect(calls.filter((u) => u.includes("format=metadata"))).toHaveLength(5);

    // second sync: nothing new, nothing fetched again
    const again = fakeGoogle();
    const second = await syncInbox({ inbox, applications: memoryApps(apps), google: GOOGLE, box, fetchFn: again.fn, chat: null, allowAI: async () => true });
    expect(second.added).toBe(0);
    expect(again.calls.filter((u) => u.includes("format=metadata"))).toHaveLength(0);
    expect(again.calls.filter((u) => u.includes("format=full"))).toHaveLength(0); // m1 was checked once already
  });

  it("finds a rejection hidden in a \"thank you for applying\" email (REPAY)", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(box.seal("refresh-token"));
    const apps: Application[] = [{ id: 7, company: "REPAY", title: "Data Scientist", url: "https://x/7", source: null, externalId: null, status: "applied", referralContact: null, notes: null, appliedAt: null, createdAt: "2026-12-20T00:00:00Z", updatedAt: "2026-12-20T00:00:00Z", resume: null }];
    const body = "Dear Hiral, Thank you for your interest in the Data Scientist position. Although your background and credentials are quite impressive, another candidate whose qualifications appear to more closely fit our current needs has been selected.";
    const confirm = "We received your application. Unfortunately, due to the volume we can't reply to everyone. If you're selected for an interview, we'll be in touch.";
    const b64 = (t: string) => Buffer.from(t).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");
    const msgs: Record<string, { subject: string; snippet: string; body: string; from: string }> = {
      r1: { from: "repay@myworkday.com", subject: "Thank You for Applying with REPAY!", snippet: "Dear Hiral , Thank you for your interest in the Data Scientist position.", body },
      r2: { from: '"Acme Careers" <no-reply@greenhouse.io>', subject: "Thank you for applying to Acme", snippet: "We received your application", body: confirm },
    };
    const fn = (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "access" }));
      if (url.includes("/messages?")) return new Response(JSON.stringify({ messages: Object.keys(msgs).map((id) => ({ id })) }));
      const m = url.match(/\/messages\/(\w+)\?/)!;
      const x = msgs[m[1]];
      const headers = [{ name: "From", value: x.from }, { name: "Subject", value: x.subject }];
      if (url.includes("format=full")) return new Response(JSON.stringify({ payload: { mimeType: "text/plain", headers, body: { data: b64(x.body) } } }));
      return new Response(JSON.stringify({ id: m[1], threadId: `t-${m[1]}`, snippet: x.snippet, internalDate: String(Date.parse("2026-12-29T08:56:00Z")), payload: { headers } }));
    }) as typeof fetch;
    const result = await syncInbox({ inbox, applications: memoryApps(apps), google: GOOGLE, box, fetchFn: fn, chat: null, allowAI: async () => true });
    expect(inbox.rows.find((r) => r.gmailId === "r1")?.category).toBe("rejection");
    expect(inbox.rows.find((r) => r.gmailId === "r1")?.statusChange).toEqual({ from: "applied", to: "rejected" });
    expect(apps[0].status).toBe("rejected");
    expect(result.moved).toEqual([{ company: "REPAY", title: "Data Scientist", from: "applied", to: "rejected" }]);
    expect(inbox.rows.find((r) => r.gmailId === "r2")?.category).toBe("applied"); // "Unfortunately, we can't reply to everyone" is not a no
  });

  it("cleans up non-job emails saved by older rules (the Domino's reminder)", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(box.seal("refresh"));
    await inbox.insert([{ gmailId: "old1", threadId: "t", fromName: "Domino's Pizza", fromEmail: "dominos@e-offers.dominos.com", subject: "Friendly reminder: Get 50% OFF menu-priced pizzas", snippet: "The clock is ticking.", receivedAt: new Date("2026-12-27"), category: "reminder", sortedBy: "rule", applicationId: null, statusChange: null }]);
    const r = await syncInbox({ inbox, applications: memoryApps([]), google: GOOGLE, box, fetchFn: fakeGoogle().fn, chat: null, allowAI: async () => false });
    expect(r.hidden).toBe(1);
    expect((await inbox.list()).some((e) => e.fromName === "Domino's Pizza")).toBe(false);
  });

  it("hides unsure emails when the AI limit is reached (never shows possibly personal mail)", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(box.seal("refresh"));
    await syncInbox({ inbox, applications: memoryApps(appsFixture()), google: GOOGLE, box, fetchFn: fakeGoogle().fn, chat: async () => { throw new Error("should not be called"); }, allowAI: async () => false });
    expect(inbox.rows.find((r) => r.gmailId === "m5")?.category).toBe("ignored");
    expect((await inbox.list()).map((e) => e.gmailId).sort()).toEqual(["m1", "m2", "m4"]);
  });

  it("forgets the connection when access was removed in Google", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(box.seal("refresh"));
    await expect(syncInbox({ inbox, applications: memoryApps([]), google: GOOGLE, box, fetchFn: fakeGoogle({ revoked: true }).fn, chat: null, allowAI: async () => false })).rejects.toThrow(/Connect Gmail again/);
    expect(await inbox.account()).toBeNull();
  });
});

describe("inbox API", () => {
  async function call(app: ReturnType<typeof createApp>, method: string, path: string, cookie = "") {
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, redirect: "manual", headers: cookie ? { Cookie: cookie } : {} });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text.startsWith("{") ? text : "null") : null, location: res.headers.get("location"), setCookie: res.headers.getSetCookie() };
    } finally {
      server.close();
    }
  }

  it("connect -> Google -> callback stores the token encrypted; sync and undo work", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(null);
    const apps = [{ id: 1, company: "Robinhood", title: "Software Engineer", url: "https://x/1", source: null, externalId: null, status: "applied" as Status, referralContact: null, notes: null, appliedAt: null, createdAt: "2026-12-19T00:00:00Z", updatedAt: "2026-12-19T00:00:00Z", resume: null }];
    const google = fakeGoogle();
    const tokenFetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("oauth2.googleapis.com/token") && String(init?.body).includes("authorization_code")) {
        return new Response(JSON.stringify({ access_token: "a", refresh_token: "1//secret-refresh", scope: "openid email https://www.googleapis.com/auth/gmail.readonly" }));
      }
      if (url.includes("userinfo")) return new Response(JSON.stringify({ email: "Me@Gmail.com" }));
      return google.fn(input, init);
    }) as typeof fetch;
    const app = createApp({ ...testDeps(), google: GOOGLE, inbox: () => inbox, applications: () => memoryApps(apps), secretBox: async () => box, fetchFn: tokenFetch, chat: () => null });

    const start = await call(app, "GET", "/api/gmail/connect");
    const url = new URL(start.location!);
    expect(url.searchParams.get("scope")).toContain("gmail.readonly");
    expect(url.searchParams.get("scope")).not.toMatch(/gmail\.(send|modify|compose)|mail\.google\.com/);
    expect(url.searchParams.get("redirect_uri")).toBe("http://localhost:5173/api/gmail/callback");
    expect(url.searchParams.get("access_type")).toBe("offline");
    const state = url.searchParams.get("state")!;
    expect((await call(app, "GET", `/api/gmail/callback?code=c&state=forged`, `jm_gmail_state=${state}`)).location).toMatch(/error=/);
    const back = await call(app, "GET", `/api/gmail/callback?code=c&state=${state}`, `jm_gmail_state=${state}`);
    expect(back.location).toBe("/inbox?connected=1");
    const acct = await inbox.account();
    expect(acct?.email).toBe("me@gmail.com");
    expect(acct?.sealedToken).not.toContain("secret-refresh"); // stored encrypted
    expect(box.open(acct!.sealedToken)).toBe("1//secret-refresh");

    const sync = await call(app, "POST", "/api/inbox/sync");
    expect(sync.status).toBe(200);
    expect(apps[0].status).toBe("rejected");
    const list = await call(app, "GET", "/api/inbox");
    expect(list.body).toMatchObject({ connected: true, email: "me@gmail.com", googleReady: true });
    const moved = list.body.emails.find((e: InboxEmail) => e.statusChange);
    expect(moved.statusChange).toEqual({ from: "applied", to: "rejected" });
    expect((await call(app, "POST", `/api/inbox/${moved.id}/undo`)).status).toBe(200);
    expect(apps[0].status).toBe("applied");
    expect((await call(app, "POST", `/api/inbox/${moved.id}/undo`)).status).toBe(404); // only once

    expect((await call(app, "DELETE", "/api/gmail")).status).toBe(200);
    expect(google.calls.some((u) => u.includes("oauth2.googleapis.com/revoke"))).toBe(true);
    expect((await call(app, "GET", "/api/inbox")).body).toMatchObject({ connected: false, emails: [] });
  });

  it("explains when Google isn't set up", async () => {
    const app = createApp({ ...testDeps(), google: null, inbox: () => memoryInbox(null) });
    expect((await call(app, "GET", "/api/inbox")).body).toMatchObject({ googleReady: false, connected: false });
    expect((await call(app, "POST", "/api/inbox/sync")).body.error).toMatch(/GOOGLE_CLIENT_ID/);
  });
});

describe("background Gmail checking", () => {
  it("checks everyone who connected Gmail, and never runs two checks for one person at once", async () => {
    const box = secretBox(randomBytes(32));
    const inboxes = new Map([[1, memoryInbox(box.seal("r1"))], [2, memoryInbox(box.seal("r2"))]]);
    const apps = new Map([[1, memoryApps([])], [2, memoryApps([])]]);
    const app = createApp({
      ...testDeps(), google: GOOGLE, secretBox: async () => box, fetchFn: fakeGoogle().fn, chat: () => null,
      inbox: (id) => inboxes.get(id)!, applications: (id) => apps.get(id)!,
      connectedUsers: async () => [{ id: 1, email: "a@x.com" }, { id: 2, email: "b@x.com" }],
    });
    const round = app.locals.checkAllInboxes as () => Promise<{ users: number; added: number }>;
    const [first, overlapping] = await Promise.all([round(), round()]);
    expect(first.users).toBe(2);
    expect(first.added + overlapping.added).toBe(6);           // 3 job emails each, counted once
    expect((await inboxes.get(1)!.status()).unread).toBe(3);
    expect((await inboxes.get(2)!.status()).latestId).not.toBeNull();
    expect((await round()).added).toBe(0);                     // nothing new the next time
  });
});

describe("opening an email in JobMatch", () => {
  const b64 = (s: string) => Buffer.from(s).toString("base64").replace(/\+/g, "-").replace(/\//g, "_");

  it("reads the HTML and text parts and lists attachments", async () => {
    const { readMessage } = await import("../src/gmail.js");
    const r = readMessage({
      mimeType: "multipart/mixed",
      parts: [
        { mimeType: "multipart/alternative", parts: [
          { mimeType: "text/plain", body: { data: b64("Hi Hiral, café ✓") } },
          { mimeType: "text/html", body: { data: b64("<p>Hi <b>Hiral</b></p>") } },
        ] },
        { mimeType: "application/pdf", filename: "Offer.pdf", body: { attachmentId: "att1", size: 1234 } },
      ],
    });
    expect(r).toEqual({ html: "<p>Hi <b>Hiral</b></p>", text: "Hi Hiral, café ✓", attachments: ["Offer.pdf"] });
  });

  it("fetches the full email only for your own emails, and marks it read", async () => {
    const box = secretBox(randomBytes(32));
    const inbox = memoryInbox(box.seal("refresh"));
    await inbox.insert([{ gmailId: "m9", threadId: "t9", fromName: "Stripe", fromEmail: "careers@stripe.com", subject: "Interview", snippet: "", receivedAt: new Date(), category: "interview", sortedBy: "rule", applicationId: null, statusChange: null }]);
    const calls: string[] = [];
    const fetchFn = (async (input: string | URL | Request) => {
      const url = String(input); calls.push(url);
      if (url.includes("oauth2.googleapis.com/token")) return new Response(JSON.stringify({ access_token: "a" }));
      if (url.includes("/messages/m9?format=full")) return new Response(JSON.stringify({ payload: { mimeType: "text/html", headers: [{ name: "Subject", value: "Interview" }, { name: "From", value: "Stripe <careers@stripe.com>" }], body: { data: b64("<h1>Let's talk</h1>") } } }));
      return new Response(null, { status: 404 });
    }) as typeof fetch;
    const app = createApp({ ...testDeps(), google: GOOGLE, inbox: () => inbox, secretBox: async () => box, fetchFn });
    const server = app.listen(0);
    const { port } = server.address() as { port: number };
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/inbox/1/message`);
      expect(res.headers.get("cache-control")).toBe("no-store");
      const body = await res.json();
      expect(body).toMatchObject({ subject: "Interview", html: "<h1>Let's talk</h1>" });
      expect(body.gmailLink).toContain("#all/t9");
      expect(inbox.rows[0].isRead).toBe(true);
      expect((await fetch(`http://127.0.0.1:${port}/api/inbox/99/message`)).status).toBe(404); // not yours / not there
      await fetch(`http://127.0.0.1:${port}/api/inbox/1/message`);
      expect(calls.filter((u) => u.includes("oauth2.googleapis.com/token"))).toHaveLength(1); // access token reused
    } finally {
      server.close();
    }
  });
});
