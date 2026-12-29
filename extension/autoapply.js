// Quick Apply and the apply queue, run by the extension's background worker.
//   The JobMatch page sends jobs (bridge.js) -> we open the first one in a new tab -> when the
//   application form is on screen we fill it (profile, resume, AI answers if on) and show a bar at
//   the bottom: "I submitted it, next job" / "Skip" / "Stop". We NEVER press the site's Submit button.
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

// ---- opening jobs ----
async function openNext(state) {
  const { state: next, job } = Q.next(state);
  if (!job) {
    await setState(null);
    return null;
  }
  const tab = await chrome.tabs.create({ url: job.url, active: true });
  next.current.tabId = tab.id;
  await setState(next);
  return tab.id;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  handle(msg, sender).then(sendResponse, (err) => sendResponse({ ok: false, error: err.message || String(err) }));
  return true; // answer comes later
});

async function handle(msg, sender) {
  if (msg?.type === "status") {
    if (!Q.APPS[msg.app]) return { ok: false, error: "Unknown JobMatch site" };
    return { ok: true, version: chrome.runtime.getManifest().version, autoFill: await autoFillOn() };
  }
  if (msg?.type === "apply") {
    if (!Q.APPS[msg.app]) return { ok: false, error: "Unknown JobMatch site" };
    if (!(await autoFillOn())) return { ok: false, needsSetup: true, error: "Turn on auto-fill in the JobMatch extension first" };
    const old = await getState();
    if (old?.current?.tabId) await removeBar(old.current.tabId);
    await openNext(Q.start(msg.app, msg.jobs));
    return { ok: true };
  }
  // The bar's buttons: only from the tab we're filling.
  const state = await getState();
  if (!state?.current || sender.tab?.id !== state.current.tabId) return { ok: false, error: "Not the job being applied to" };
  const tabId = state.current.tabId;
  if (msg?.type === "submitted") {
    const j = state.current.job;
    const [source, ...rest] = (j.id || "").split(":");
    await api(state.app, "/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company: j.company, title: j.title, url: j.url, source: rest.length ? source : "manual", externalId: rest.join(":") || undefined, status: "applied" }),
    }).catch(() => {});
    await afterJob(state, tabId, "Saved to Applications.");
    return { ok: true };
  }
  if (msg?.type === "skip") {
    await afterJob(state, tabId, "Skipped.");
    return { ok: true };
  }
  if (msg?.type === "stop") {
    await setState(null);
    await removeBar(tabId);
    return { ok: true };
  }
  if (msg?.type === "refill") {
    await setState({ ...state, current: { ...state.current, filledUrls: [] } });
    const tab = await chrome.tabs.get(tabId);
    await fillTab(tabId, tab.url);
    return { ok: true };
  }
  return { ok: false, error: "Unknown request" };
}

async function afterJob(state, tabId, text) {
  if (state.queue.length) {
    await removeBar(tabId);
    await openNext(state);
  } else {
    await setState(null);
    await showBar(tabId, { title: `${text} That was the last one.`, lines: [], buttons: [] });
    setTimeout(() => removeBar(tabId), 4000);
  }
}

// ---- filling when the page is ready ----
const timers = new Map();
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (!change.url && change.status !== "complete") return;
  clearTimeout(timers.get(tabId));
  // Wait a moment: forms are often drawn by the page's scripts after it "loads".
  timers.set(tabId, setTimeout(() => fillTab(tabId, tab.url).catch(() => {}), 1500));
});
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const state = await getState();
  if (state?.current?.tabId === tabId) await setState(null); // closing the tab stops the queue
});

async function fillTab(tabId, url) {
  let state = await getState();
  if (!Q.shouldFill(state, tabId, url)) return;
  if (!(await autoFillOn())) return;
  const c = state.current;
  const buttons = (last) => [
    { type: "submitted", text: last ? "I submitted it" : "I submitted it, next job", primary: true },
    { type: "skip", text: last ? "Skip" : "Skip this job" },
    { type: "refill", text: "Fill again" },
    { type: "stop", text: "Stop" },
  ];
  const last = state.queue.length === 0;
  try {
    await showBar(tabId, { title: `JobMatch is filling: ${Q.label(c)}…`, lines: [], buttons: [] });
    const profile = await getJson(state.app, "/profile");
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["fields.js", "autofill.js"] });
    const runs = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: (p) => (self.JobMatchAutofill ? self.JobMatchAutofill(p) : null),
      args: [profile],
    });
    const total = { filled: [], needsYou: [], skippedPersonal: [], openQuestions: [], hasFileInput: false };
    for (const r of runs) {
      if (!r.result) continue;
      for (const k of ["filled", "needsYou", "skippedPersonal", "openQuestions"]) total[k].push(...r.result[k]);
      total.hasFileInput ||= r.result.hasFileInput;
    }
    const noForm = !total.filled.length && !total.needsYou.length && !total.openQuestions.length && !total.hasFileInput;
    if (noForm) {
      // A job description page: the form is behind its "Apply" button. Fill when it appears.
      await showBar(tabId, { title: Q.label(c), lines: ["Open the application form (the Apply button on this page). JobMatch fills it as soon as it appears."], buttons: buttons(last).filter((b) => b.type !== "submitted") });
      return;
    }
    state = Q.markFilled(state, url);
    await setState(state);

    const lines = [];
    if (total.filled.length) lines.push(`Filled ${new Set(total.filled).size} fields (outlined in green).`);
    if (total.hasFileInput) {
      const attached = await attachResume(state.app, tabId, c.job.url);
      lines.push(attached ? `Resume attached: ${attached}.` : "Attach your resume yourself.");
    }
    const { aiAnswers } = await chrome.storage.local.get("aiAnswers");
    let yourself = [];
    if (total.openQuestions.length && aiAnswers !== "off") {
      const r = await answerQuestions(state.app, tabId, c.job, total.openQuestions);
      if (r.filled) lines.push(`AI answered ${r.filled} question${r.filled === 1 ? "" : "s"} from your resume${r.toCheck ? `, ${r.toCheck} outlined in orange to check` : ""}.`);
      yourself = r.yourself;
    } else {
      yourself = total.openQuestions.map((q) => q.question);
    }
    const needs = [...new Set([...total.needsYou, ...yourself])];
    if (needs.length) {
      const list = `${needs.slice(0, 4).join("; ")}${needs.length > 4 ? ` and ${needs.length - 4} more` : ""}`;
      lines.push(`Needs you: ${list}${/[.?!:]$/.test(list) ? "" : "."}`);
    }
    if (total.skippedPersonal.length) lines.push("Personal questions (gender, race, veteran, disability) are left for you.");
    lines.push("Check everything, then press the site's Submit button.");
    await showBar(tabId, { title: Q.label(c), lines, buttons: buttons(last) });
  } catch (err) {
    await showBar(tabId, { title: Q.label(c), lines: [`Couldn't fill this page: ${err.message || err}`], buttons: buttons(last) }).catch(() => {});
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

// ---- the bar at the bottom of the application page ----
async function showBar(tabId, data) {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: drawBar, args: [data] });
}
async function removeBar(tabId) {
  await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, func: () => document.getElementById("jobmatch-bar")?.remove() }).catch(() => {});
}

// Runs inside the page. Its own shadow root, so the site's styles don't touch it (and it doesn't touch theirs).
function drawBar(data) {
  let host = document.getElementById("jobmatch-bar");
  if (!host) {
    host = document.createElement("div");
    host.id = "jobmatch-bar";
    host.style.cssText = "position:fixed;left:16px;right:16px;bottom:16px;z-index:2147483647;";
    host.attachShadow({ mode: "open" });
    document.documentElement.append(host);
  }
  const root = host.shadowRoot;
  const style = document.createElement("style");
  style.textContent = `
    .bar{max-width:760px;margin:0 auto;background:#fff;color:#1f2328;border:1px solid #d0d7de;border-radius:14px;
      box-shadow:0 8px 30px rgba(0,0,0,.18);padding:14px 16px;font:14px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
    .top{display:flex;align-items:center;gap:8px;font-weight:600}
    .dot{width:10px;height:10px;border-radius:50%;background:#3451b2;flex:none}
    ul{margin:6px 0 0;padding-left:18px;color:#57606a} li{margin:2px 0}
    .btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
    button{font:inherit;border-radius:999px;border:1px solid #d0d7de;background:#fff;padding:6px 14px;cursor:pointer}
    button.primary{background:#3451b2;border-color:#3451b2;color:#fff}
    button:disabled{opacity:.6;cursor:default}`;
  const bar = document.createElement("div");
  bar.className = "bar";
  bar.setAttribute("role", "status");
  const top = document.createElement("div");
  top.className = "top";
  top.append(Object.assign(document.createElement("span"), { className: "dot" }), document.createTextNode(data.title));
  bar.append(top);
  if (data.lines.length) {
    const ul = document.createElement("ul");
    for (const line of data.lines) ul.append(Object.assign(document.createElement("li"), { textContent: line }));
    bar.append(ul);
  }
  if (data.buttons.length) {
    const btns = document.createElement("div");
    btns.className = "btns";
    for (const b of data.buttons) {
      const el = Object.assign(document.createElement("button"), { type: "button", textContent: b.text, className: b.primary ? "primary" : "" });
      el.addEventListener("click", () => {
        for (const x of btns.querySelectorAll("button")) x.disabled = true;
        chrome.runtime.sendMessage({ type: b.type }, () => void chrome.runtime.lastError);
      });
      btns.append(el);
    }
    bar.append(btns);
  }
  root.replaceChildren(style, bar);
}
