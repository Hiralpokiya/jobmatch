// Quick Apply, run by the extension's background worker.
//   The JobMatch page sends a job (bridge.js) -> we open it in a new tab -> when the application form is
//   on screen we fill it quietly (profile, resume, AI answers if on). Nothing is drawn on the job site and
//   we NEVER press its Submit button. Back on JobMatch, the page asks "Did you apply?" (and opens the
//   next job of your queue). For details of what was filled, open the side panel.
// State lives in chrome.storage.session, because Chrome stops idle background workers.
const Q = self.JobMatchQueue;
const ALL_SITES = ["https://*/*"]; // career pages embed forms from anywhere; asked once, in the side panel

async function getState() {
  return (await chrome.storage.session.get("apply")).apply ?? null;
}
async function setState(state) {
  await chrome.storage.session.set({ apply: state });
}

// Auto-fill needs the one-time permission, and can be switched off in the side panel.
async function autoFillOn() {
  const { autoFill } = await chrome.storage.local.get("autoFill");
  if (autoFill === "off") return false;
  return chrome.permissions.contains({ origins: ALL_SITES });
}

// ---- JobMatch API, as you (same session cookie as the website) ----
async function api(app, path, init = {}) {
  const cookie = await chrome.cookies.get({ url: app, name: "jm_session" }).catch(() => null);
  const headers = { ...(init.headers || {}), ...(cookie ? { Authorization: `Bearer ${cookie.value}` } : {}) };
  const res = await fetch(`${Q.APPS[app]}${path}`, { ...init, headers, signal: AbortSignal.timeout(90_000) });
  if (res.status === 401) throw new Error("Sign in to JobMatch first");
  return res;
}
async function getJson(app, path) {
  const res = await api(app, path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

// ---- opening the job ----
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type?.startsWith("auto")) return false; // auto-apply: autosubmit.js answers
  handle(msg).then(sendResponse, (err) => sendResponse({ ok: false, error: err.message || String(err) }));
  return true; // answer comes later
});

async function handle(msg) {
  if (!Q.APPS[msg?.app]) return { ok: false, error: "Unknown JobMatch site" };
  if (msg.type === "status") {
    return { ok: true, version: chrome.runtime.getManifest().version, autoFill: await autoFillOn(), autoSubmit: true };
  }
  if (msg.type === "apply") {
    if (!(await autoFillOn())) return { ok: false, needsSetup: true, error: "Turn on auto-fill in the JobMatch extension first" };
    const { state, job } = Q.next(Q.start(msg.app, msg.jobs));
    const tab = await chrome.tabs.create({ url: job.url, active: true });
    state.current.tabId = tab.id;
    await setState(state);
    return { ok: true };
  }
  return { ok: false, error: "Unknown request" };
}

// ---- filling when the form is on screen ----
const timers = new Map();
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && change.status !== "complete") return;
  clearTimeout(timers.get(tabId));
  // Wait a moment: forms are often drawn by the page's scripts after it "loads".
  timers.set(tabId, setTimeout(() => fillTab(tabId, tab.url).catch(() => {}), 1500));
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  if (state?.current?.tabId === tabId) await setState(null);
});

async function fillTab(tabId, url) {
  let state = await getState();
  if (!Q.shouldFill(state, tabId, url)) return;
  if (!(await autoFillOn())) return;
  const c = state.current;
  try {
    const profile = await getJson(state.app, "/profile");
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["fields.js", "autofill.js"] });
    const runs = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: (p) => (self.JobMatchAutofill ? self.JobMatchAutofill(p) : null),
      args: [profile],
    });
    const total = { filled: [], needsYou: [], openQuestions: [], hasFileInput: false };
    for (const r of runs) {
      if (!r.result) continue;
      for (const k of ["filled", "needsYou", "openQuestions"]) total[k].push(...r.result[k]);
      total.hasFileInput ||= r.result.hasFileInput;
    }
    // A job description page: the form is behind its "Apply" button. Filled when it appears.
    if (!total.filled.length && !total.needsYou.length && !total.openQuestions.length && !total.hasFileInput) return;
    state = Q.markFilled(state, url);
    await setState(state);
    if (total.hasFileInput) await attachResume(state.app, tabId, c.job.url);
    const { aiAnswers } = await chrome.storage.local.get("aiAnswers");
    if (total.openQuestions.length && aiAnswers !== "off") await answerQuestions(state.app, tabId, c.job, total.openQuestions);
    // A small check mark on the extension icon for this tab: it was filled.
    chrome.action.setBadgeText({ tabId, text: "✓" }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#1a7f37" }).catch(() => {});
  } catch {
    // Not signed in, or the page changed while filling: the side panel's Autofill button still works.
  }
}

// The resume tailored for this job if you saved one, else the one used for matching.
async function attachResume(app, tabId, jobUrl) {
  try {
    const info = await getJson(app, `/jobs-by-url?url=${encodeURIComponent(jobUrl)}`).catch(() => ({}));
    let resume = info.tailoredResume;
    if (!resume) resume = (await getJson(app, "/resumes")).find((r) => r.isActive);
    if (!resume) return null;
    const res = await api(app, `/resumes/${resume.id}/pdf`);
    if (!res.ok) return null;
    const filename = res.headers.get("X-Filename") || "Resume.pdf";
    const bytes = new Uint8Array(await res.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const runs = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: (b64, name) => (self.JobMatchAttach ? self.JobMatchAttach(b64, name) : null),
      args: [btoa(binary), filename],
    });
    const results = runs.map((x) => x.result);
    if (results.includes("attached")) return `${filename} (${resume.name})`;
    if (results.includes("already")) return "a file was already there";
    return null;
  } catch {
    return null;
  }
}

async function answerQuestions(app, tabId, job, openQuestions) {
  const seen = new Set();
  const questions = openQuestions.filter((q) => !seen.has(q.question) && seen.add(q.question));
  const out = { filled: 0, toCheck: 0, yourself: [] };
  try {
    const res = await api(app, "/answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questions: questions.map((q) => q.question), jobId: job.id || undefined, company: job.company, title: job.title }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
    for (let i = 0; i < questions.length; i++) {
      const a = body.answers[i];
      if (!a || !a.answer || a.answer.startsWith("[")) {
        out.yourself.push(questions[i].question);
        continue;
      }
      const warn = a.flags.length > 0;
      const runs = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: (id, text, w) => (self.JobMatchInsert ? self.JobMatchInsert(id, text, w) : false),
        args: [questions[i].id, a.answer, warn],
      });
      if (runs.some((r) => r.result)) {
        out.filled++;
        if (warn) out.toCheck++;
      } else out.yourself.push(questions[i].question);
    }
  } catch {
    out.yourself = questions.map((q) => q.question);
  }
  return out;
}
