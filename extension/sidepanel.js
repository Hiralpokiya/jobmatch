// The side panel. It follows the tab you're on: shows that job, people you know there,
// and fills the application form when you click Autofill.
// Which JobMatch to talk to: the live site (default) or the app running on this computer.
// Picked at the bottom of the panel and remembered in this extension's storage.
const SERVERS = {
  live: { label: "Live site", app: "https://jobmatch-uw55.onrender.com", api: "https://jobmatch-uw55.onrender.com/api" },
  local: { label: "This computer", app: "http://localhost:5173", api: "http://127.0.0.1:4000/api" },
};
let serverKey = (() => { try { return localStorage.getItem("jobmatch.server") === "local" ? "local" : "live"; } catch { return "live"; } })();
let API = SERVERS[serverKey].api;
let APP = SERVERS[serverKey].app;

// Points every "Open JobMatch" style link at the chosen server.
function applyServer() {
  API = SERVERS[serverKey].api;
  APP = SERVERS[serverKey].app;
  $("server").value = serverKey;
  $("open-app").href = APP;
  $("profile-link").href = `${APP}/profile`;
  $("tailor").href = APP;
}
const $ = (id) => document.getElementById(id);
// Application systems companies embed in their own career pages.
const APPLICATION_SITES = [
  "https://*.greenhouse.io/*", "https://*.lever.co/*", "https://*.ashbyhq.com/*",
  "https://*.myworkdayjobs.com/*", "https://*.smartrecruiters.com/*", "https://*.workable.com/*",
  "https://*.icims.com/*", "https://*.jobvite.com/*", "https://*.bamboohr.com/*",
];
const FIT_TEXT = { strong: "Strong match", good: "Good match", possible: "Possible match" };
const COLORS = ["#2b59c3", "#0f766e", "#7c3aed", "#b45309", "#be123c", "#15803d", "#0369a1", "#9333ea"];

let profile = null;
let currentTab = null;      // { id, url }
let activeResume = null;    // { id, name } used for matching
let pageJob = null;         // what /jobs-by-url said about this page
let openQuestions = [];     // [{ id, question }] found by the last Autofill

// "Also answer open questions with AI": remembered in this extension's own storage.
try { $("ai-on").checked = localStorage.getItem("jobmatch.aiAnswers") !== "off"; } catch { /* ignore */ }
$("ai-on").addEventListener("change", () => {
  const value = $("ai-on").checked ? "on" : "off";
  try { localStorage.setItem("jobmatch.aiAnswers", value); } catch { /* ignore */ }
  chrome.storage.local.set({ aiAnswers: value }); // the background worker reads it for Quick Apply
});
chrome.storage.local.set({ aiAnswers: $("ai-on").checked ? "on" : "off" });

// "Fill applications JobMatch opens": needs permission to fill forms on any site (career pages embed
// forms from many places). Asked once, when you switch it on; switching it off keeps the permission.
const ALL_SITES = ["https://*/*"];
(async () => {
  const { autoFill } = await chrome.storage.local.get("autoFill");
  const allowed = await chrome.permissions.contains({ origins: ALL_SITES });
  $("auto-on").checked = allowed && autoFill !== "off";
})();
$("auto-on").addEventListener("change", () => {
  if (!$("auto-on").checked) return chrome.storage.local.set({ autoFill: "off" });
  chrome.permissions.request({ origins: ALL_SITES }, (granted) => {
    $("auto-on").checked = !!granted;
    chrome.storage.local.set({ autoFill: granted ? "on" : "off" });
    if (!granted) showError("Auto-fill needs permission to fill application forms. Switch it on again and choose Allow.");
  });
});

// Calls the JobMatch API as you. When you sign in on the JobMatch website, the
// server gives your browser a session cookie. The extension reads that cookie (the "cookies"
// permission, for localhost only) and sends it as "Authorization: Bearer <token>".
async function api(path, init = {}) {
  const cookie = await chrome.cookies.get({ url: APP, name: "jm_session" }).catch(() => null);
  const headers = { ...(init.headers || {}), ...(cookie ? { Authorization: `Bearer ${cookie.value}` } : {}) };
  // The free live server sleeps when idle and takes up to a minute to wake: say so instead of looking stuck.
  const slow = serverKey === "live" ? setTimeout(() => { $("who").textContent = "Waking up JobMatch… (up to a minute)"; }, 3000) : null;
  let res;
  try {
    res = await fetch(`${API}${path}`, { ...init, headers, signal: AbortSignal.timeout(90_000) });
  } finally {
    if (slow) clearTimeout(slow);
  }
  if (res.status === 401) throw new Error(`Sign in to JobMatch first: open ${APP}, sign in, then click the JobMatch icon again.`);
  return res;
}

const getJson = async (path) => {
  const res = await api(path);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
};

function showError(text) {
  $("error").textContent = text;
  $("error").hidden = !text;
}

function colorFor(name) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

function fillList(boxId, listId, items) {
  $(listId).replaceChildren(...items.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $(boxId).hidden = items.length === 0;
}

// ---- once: your profile and resume ----
async function loadYou() {
  try {
    profile = await getJson("/profile");
    const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
    $("who").textContent = name ? `${name} · ${profile.email ?? ""}` : "Profile is empty";
    $("profile-dot").hidden = !!(name && profile.email);
    $("fill").disabled = !(name && profile.email);
    if (!name || !profile.email) showError("Fill in your profile first: open \"Your autofill information\" below.");
  } catch (err) {
    $("who").textContent = "Not connected";
    const msg = err instanceof Error ? err.message : "";
    showError(msg.startsWith("Sign in")
      ? msg
      : serverKey === "live"
        ? "Can't reach the live JobMatch right now. Wait a moment and click Refresh."
        : "Can't reach JobMatch on this computer. Start the server (cd ~/jobmatch/server && npm run dev), then click Refresh.");
    return false;
  }
  try {
    const active = (await getJson("/resumes")).find((r) => r.isActive);
    activeResume = active ? { id: active.id, name: active.name } : null;
    showResume();
  } catch {
    $("resume-name").textContent = "Couldn't load";
  }
  return true;
}

// ---- every time the tab changes: which job is this? ----
async function loadPage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab ? { id: tab.id, url: tab.url || "" } : null;
  $("result").hidden = true;
  $("ai").hidden = true;
  openQuestions = [];
  pageJob = null;
  showResume();
  $("fit").hidden = true;
  $("people").hidden = true;
  $("job-note").hidden = true;

  if (!currentTab || !/^https?:/.test(currentTab.url) || currentTab.url.startsWith(APP)) {
    setJob("", "Open a job application", "?");
    return;
  }
  let info;
  try {
    info = await getJson(`/jobs-by-url?url=${encodeURIComponent(currentTab.url)}`);
  } catch {
    setJob("", tab.title || "This page", "?");
    return;
  }

  let company = "";
  pageJob = info;
  showResume();
  if (info.found) {
    company = info.job.company;
    setJob(company, info.job.title, company);
    if (info.fit) {
      $("fit").textContent = FIT_TEXT[info.fit];
      $("fit").className = `fit fit-${info.fit}`;
      $("fit").hidden = false;
    }
    if (!info.onList) note("This job doesn't pass your current JobMatch filters.");
    $("tailor").href = `${APP}/jobs/${encodeURIComponent(info.job.id)}`;
    $("tailor").removeAttribute("aria-disabled");
  } else {
    company = info.board ? info.board.charAt(0).toUpperCase() + info.board.slice(1) : "";
    setJob(company, tab.title || "This page", company || "?");
    note("Not in today's JobMatch list. Autofill still works here.");
    $("tailor").href = APP;
    $("tailor").setAttribute("aria-disabled", "true");
  }

  if (company) loadPeople(company, info.found ? info.job.id : null);
}

// Which resume Autofill will attach: the version tailored for this job, else the one used for matching.
function resumeToAttach() {
  return pageJob?.tailoredResume ?? activeResume;
}
function showResume() {
  const r = resumeToAttach();
  $("resume-name").textContent = r ? r.name : "No resume selected";
  $("resume-why").textContent = pageJob?.tailoredResume ? "Tailored for this job" : r ? "Your resume used for matching. Tailor it for this job first for a better fit." : "";
}

function setJob(company, title, logoName) {
  $("job-company").textContent = company || "Job";
  $("job-title").textContent = title;
  $("logo").textContent = (logoName || "?").charAt(0).toUpperCase();
  $("logo").style.background = company ? colorFor(company) : "#9aa0a6";
}

function note(text) {
  $("job-note").textContent = text;
  $("job-note").hidden = false;
}

async function loadPeople(company, jobId) {
  try {
    const { connections } = await getJson(`/referrals?company=${encodeURIComponent(company)}`);
    if (!connections.length) return;
    const chips = connections.slice(0, 4).map((c) => Object.assign(document.createElement("span"), { textContent: (c.firstName || "?").charAt(0).toUpperCase(), title: `${c.firstName} ${c.lastName}` }));
    if (connections.length > 4) chips.push(Object.assign(document.createElement("span"), { textContent: `${connections.length - 4}+` }));
    $("people-chips").replaceChildren(...chips);
    $("people").firstElementChild.textContent = `${connections.length} ${connections.length === 1 ? "person" : "people"} you know here`;
    $("people").href = jobId ? `${APP}/jobs/${encodeURIComponent(jobId)}` : APP;
    $("people").hidden = false;
  } catch {
    /* no connections imported: just don't show the row */
  }
}

// ---- Autofill ----
$("fill").addEventListener("click", () => {
  if (!currentTab || !/^https?:/.test(currentTab.url)) return showError("Open a job application page first.");
  showError("");
  // Ask Chrome for permission to fill forms on this site AND on the job-application systems that
  // companies embed in their career pages (Databricks' page shows a Greenhouse form in a frame).
  // Asked once; this must happen right away in the click.
  const origin = new URL(currentTab.url).origin;
  chrome.permissions.request({ origins: [`${origin}/*`, ...APPLICATION_SITES] }, (granted) => {
    if (!granted) return showError(`Autofill needs permission for ${new URL(origin).hostname} and the job-application sites it uses. Click Autofill again and choose Allow.`);
    runAutofill(currentTab.id);
  });
});

async function runAutofill(tabId) {
  $("fill").disabled = true;
  try {
    await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ["fields.js", "autofill.js"] });
    const runs = await chrome.scripting.executeScript({
      target: { tabId, allFrames: true }, // some forms live inside an iframe
      func: (p) => (self.JobMatchAutofill ? self.JobMatchAutofill(p) : null),
      args: [profile],
    });
    const total = { filled: [], needsYou: [], skippedPersonal: [] };
    let hasFileInput = false;
    openQuestions = [];
    for (const r of runs) {
      if (!r.result) continue;
      for (const k of Object.keys(total)) total[k].push(...r.result[k]);
      hasFileInput ||= r.result.hasFileInput;
      openQuestions.push(...r.result.openQuestions);
    }
    if (hasFileInput) {
      const attached = await attachResume(tabId);
      if (attached) total.filled.unshift(`Resume attached: ${attached}`);
      else total.needsYou.unshift("Attach your resume (PDF)");
    }
    const unique = (a) => [...new Set(a)];
    const nothing = !total.filled.length && !total.needsYou.length && !openQuestions.length;
    $("filled-title").textContent = total.filled.length
      ? `Filled ${total.filled.length} field${total.filled.length === 1 ? "" : "s"} (outlined in green)`
      : nothing
        ? "Couldn't see a form here. If the form is further down or behind an \"Apply\" button, open it first. If it's embedded from another site, click Refresh below and try again."
        : "Didn't find fields it recognises on this page";
    fillList("filled-box", "filled", unique(total.filled));
    $("filled-box").hidden = false;
    fillList("needs-box", "needs", unique(total.needsYou));
    fillList("personal-box", "personal", unique(total.skippedPersonal));
    $("result").hidden = false;
    if (openQuestions.length) {
      if ($("ai-on").checked) await answerWithAi(tabId, total.needsYou);
      else {
        const qs = unique(openQuestions.map((q) => q.question));
        fillList("needs-box", "needs", unique([...total.needsYou, ...qs]));
      }
    }
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    $("fill").disabled = false;
  }
}

// Downloads the resume as a PDF from JobMatch and puts it in the form's resume upload.
async function attachResume(tabId) {
  const r = resumeToAttach();
  if (!r) return null;
  try {
    const res = await api(`/resumes/${r.id}/pdf`);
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
    if (results.includes("attached")) return `${filename} (${r.name})`;
    if (results.includes("already")) return "a file was already attached";
    return null;
  } catch {
    return null;
  }
}

// ---- open questions: the AI answers them from your resume and fills them in ----
async function answerWithAi(tabId, needsYou) {
  const seen = new Set();
  const questions = openQuestions.filter((q) => !seen.has(q.question) && seen.add(q.question));
  $("ai").hidden = false;
  $("ai-title").textContent = `Answering ${questions.length} question${questions.length === 1 ? "" : "s"} from your resume…`;
  $("ai-list").replaceChildren();
  try {
    const res = await api("/answers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        questions: questions.map((q) => q.question),
        jobId: pageJob?.found ? pageJob.job.id : undefined,
        company: pageJob?.found ? pageJob.job.company : $("job-company").textContent,
        title: $("job-title").textContent,
      }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);

    let filled = 0;
    let toCheck = 0;
    const yourself = [];
    const items = [];
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const a = body.answers[i];
      const li = document.createElement("li");
      li.append(Object.assign(document.createElement("span"), { className: "q-text", textContent: q.question }));
      if (!a || !a.answer || a.answer.startsWith("[")) {
        yourself.push(q.question);
        li.append(Object.assign(document.createElement("span"), { className: "warn", textContent: "Left empty: your resume doesn't cover this, write it yourself." }));
        items.push(li);
        continue;
      }
      const warn = a.flags.length > 0;
      const runs = await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        func: (id, text, w) => (self.JobMatchInsert ? self.JobMatchInsert(id, text, w) : false),
        args: [q.id, a.answer, warn],
      });
      const ok = runs.some((r) => r.result);
      if (ok) filled++;
      if (warn) toCheck++;
      li.append(Object.assign(document.createElement("span"), {
        className: warn ? "warn" : "ok",
        textContent: !ok ? "Not filled (the box already had text, or the page changed)."
          : warn ? `Filled, check it: ${a.flags.join("; ")}` : "Filled.",
      }));
      li.append(Object.assign(document.createElement("div"), { className: "preview", textContent: a.answer.length > 160 ? `${a.answer.slice(0, 157)}…` : a.answer }));
      items.push(li);
    }
    $("ai-list").replaceChildren(...items);
    $("ai-title").textContent = `AI answered ${filled} of ${questions.length} question${questions.length === 1 ? "" : "s"}`
      + (toCheck ? ` · ${toCheck} outlined in orange to check` : "");
    if (yourself.length) fillList("needs-box", "needs", [...new Set([...needsYou, ...yourself])]);
  } catch (err) {
    $("ai-title").textContent = "Couldn't answer the questions";
    showError(err.message || String(err));
    fillList("needs-box", "needs", [...new Set([...needsYou, ...questions.map((q) => q.question)])]);
  }
}

// ---- keep up with the tab you're on ----
chrome.tabs.onActivated.addListener(() => loadPage());
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (tabId === currentTab?.id && (change.url || change.status === "complete")) loadPage();
});
$("server").addEventListener("change", async () => {
  serverKey = $("server").value === "local" ? "local" : "live";
  try { localStorage.setItem("jobmatch.server", serverKey); } catch { /* ignore */ }
  applyServer();
  showError("");
  if (await loadYou()) loadPage();
});
$("refresh").addEventListener("click", async () => {
  showError("");
  if (await loadYou()) loadPage();
});

applyServer();
loadYou().then((ok) => ok && loadPage());
