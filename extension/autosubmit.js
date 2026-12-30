// Auto-apply (guarded), run by the background worker. For each job, one at a time, in a background tab:
//   open -> fill (profile, resume, AI answers only if you allowed them) -> safety check -> 10-second
//   countdown shown on JobMatch (Cancel) -> click the site's Submit -> look for "thank you" -> save to Applications.
// Anything not clearly safe goes to "Needs you" and its tab stays open for you. Never touches a CAPTCHA.
// Uses api(), getJson(), attachResume(), answerQuestions() and Q from autoapply.js / queue.js.
const COUNTDOWN_MS = 10_000;
const MAX_AUTO = 25;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function autoState() {
  return (await chrome.storage.session.get("auto")).auto ?? null;
}
async function setAuto(s) {
  await chrome.storage.session.set({ auto: s });
}
async function updateItem(i, patch) {
  const s = await autoState();
  if (!s?.items[i]) return s;
  s.items[i] = { ...s.items[i], ...patch };
  await setAuto(s);
  return s;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg?.type?.startsWith("auto")) return false; // the other listener (autoapply.js) handles it
  handleAuto(msg).then(sendResponse, (err) => sendResponse({ ok: false, error: err.message || String(err) }));
  return true;
});

async function handleAuto(msg) {
  if (!Q.APPS[msg.app]) return { ok: false, error: "Unknown JobMatch site" };
  const s = await autoState();
  if (msg.type === "autoStatus") return { ok: true, state: s };
  if (msg.type === "autoStart") {
    if (!(await autoFillOn())) return { ok: false, needsSetup: true, error: "Turn on auto-fill in the JobMatch extension first" };
    if (s?.running) return { ok: false, error: "Auto-apply is already running." };
    const jobs = Q.cleanJobs(msg.jobs).slice(0, MAX_AUTO);
    if (!jobs.length) return { ok: false, error: "No jobs to apply to" };
    await setAuto({ app: msg.app, allowAI: msg.allowAI === true, running: true, stop: false, items: jobs.map((job) => ({ job, status: "waiting", reasons: [], tabId: null, until: null })) });
    void runAuto();
    return { ok: true };
  }
  if (!s) return { ok: false, error: "Auto-apply isn't running" };
  if (msg.type === "autoCancel") {
    const i = Number(msg.index);
    if (s.items[i]?.status === "countdown") await updateItem(i, { status: "needs", reasons: ["You cancelled it"] });
    return { ok: true };
  }
  if (msg.type === "autoStop") {
    s.stop = true;
    s.items = s.items.map((it) => (it.status === "waiting" ? { ...it, status: "stopped" } : it.status === "countdown" ? { ...it, status: "needs", reasons: ["Stopped before submitting"] } : it));
    await setAuto(s);
    return { ok: true };
  }
  if (msg.type === "autoOpen") {
    const item = s.items[Number(msg.index)];
    if (!item) return { ok: false, error: "No such job" };
    // Its tab if it still has one, else the posting in a new tab.
    // Auto-apply tabs live in a minimized window: bring the tab into the window you're using.
    const ok = item.tabId ? await showTab(item.tabId).then(() => true).catch(() => false) : false;
    if (!ok) {
      const tab = await chrome.tabs.create({ url: item.job.url, active: true });
      await updateItem(Number(msg.index), { tabId: tab.id });
    }
    return { ok: true };
  }
  if (msg.type === "autoClear") {
    if (!s.running) await setAuto(null);
    return { ok: true };
  }
  return { ok: false, error: "Unknown request" };
}

// One minimized window per run holds the application tabs, so nothing opens in front of you.
async function hiddenWindow() {
  const s = await autoState();
  if (s?.windowId) {
    const w = await chrome.windows.get(s.windowId).catch(() => null);
    if (w) return w.id;
  }
  const w = await chrome.windows.create({ url: "about:blank", focused: false, state: "minimized" });
  await setAuto({ ...(await autoState()), windowId: w.id });
  return w.id;
}

async function openHidden(url) {
  const windowId = await hiddenWindow();
  const tab = await chrome.tabs.create({ windowId, url, active: true }); // active inside its own window: pages draw normally
  // The blank tab the window started with isn't needed.
  const blanks = await chrome.tabs.query({ windowId, url: "about:blank" });
  for (const b of blanks) if (b.id !== tab.id) await chrome.tabs.remove(b.id).catch(() => {});
  return tab;
}

// Moves a tab from the hidden window into the window you're looking at, and shows it.
async function showTab(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const s = await autoState();
  const current = await chrome.windows.getLastFocused({ windowTypes: ["normal"] }).catch(() => null);
  if (current && tab.windowId === s?.windowId && current.id !== tab.windowId) {
    await chrome.tabs.move(tabId, { windowId: current.id, index: -1 });
  }
  const moved = await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(moved.windowId, { focused: true });
}

async function closeHiddenIfEmpty() {
  const s = await autoState();
  if (!s?.windowId) return;
  const tabs = await chrome.tabs.query({ windowId: s.windowId }).catch(() => []);
  if (!tabs.length || tabs.every((t) => t.url === "about:blank")) await chrome.windows.remove(s.windowId).catch(() => {});
}

async function runAuto() {
  // Keep the background worker awake during a run (Chrome stops idle workers after ~30 s).
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20_000);
  try {
    let s = await autoState();
    for (let i = 0; i < s.items.length; i++) {
      s = await autoState();
      if (!s || s.stop) break;
      if (s.items[i].status !== "waiting") continue;
      await applyOne(i).catch((err) => updateItem(i, { status: "needs", reasons: [`Something went wrong: ${err.message || err}`] }));
    }
  } finally {
    clearInterval(keepAlive);
    await closeHiddenIfEmpty();
    const s = await autoState();
    if (s) await setAuto({ ...s, running: false });
  }
}

function waitForLoad(tabId, ms = 30_000) {
  return new Promise((resolve) => {
    const done = () => { chrome.tabs.onUpdated.removeListener(on); clearTimeout(t); resolve(); };
    const on = (id, change) => { if (id === tabId && change.status === "complete") done(); };
    const t = setTimeout(done, ms);
    chrome.tabs.onUpdated.addListener(on);
  });
}

// A job page often isn't the form itself: Lever's form is at /apply, Ashby's at /application.
function formUrl(url) {
  try {
    const u = new URL(url);
    if (u.hostname === "jobs.lever.co" && !/\/apply\/?$/.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, "/apply");
    if (u.hostname === "jobs.ashbyhq.com" && !/\/application\/?$/.test(u.pathname)) u.pathname = u.pathname.replace(/\/?$/, "/application");
    return u.href;
  } catch {
    return url;
  }
}

async function runInFrames(tabId, func, args = []) {
  const runs = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func, args });
  return runs.filter((r) => r.result != null);
}

async function applyOne(i) {
  let s = await autoState();
  const { job } = s.items[i];
  const needs = (reasons) => updateItem(i, { status: "needs", reasons });

  // 0. Only company application forms (Greenhouse, Lever, Ashby, Workable). Others: no tab, just say why.
  if (!Q.autoApplicable(job.url)) return needs([`Links to ${Q.siteOf(job.url)}, not a company application form: open it and apply there`]);

  // 1. Open the application in the minimized auto-apply window.
  await updateItem(i, { status: "filling" });
  const tab = await openHidden(formUrl(job.url));
  await updateItem(i, { tabId: tab.id });
  await waitForLoad(tab.id);
  await sleep(2500); // forms are drawn by the page's scripts after it loads

  // 2. Fill it.
  const profile = await getJson(s.app, "/profile");
  await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["fields.js", "autofill.js", "submitcheck.js"] });
  const fills = await runInFrames(tab.id, (p) => (self.JobMatchAutofill ? self.JobMatchAutofill(p) : null), [profile]);
  const total = { filled: [], needsYou: [], openQuestions: [], hasFileInput: false };
  for (const r of fills) {
    for (const k of ["filled", "needsYou", "openQuestions"]) total[k].push(...r.result[k]);
    total.hasFileInput ||= r.result.hasFileInput;
  }
  if (!total.filled.length && !total.hasFileInput) return needs(["This page isn't an application form (the form may be behind an Apply button or a login)"]);
  if (total.hasFileInput) {
    const attached = await attachResume(s.app, tab.id, job.url);
    if (!attached) return needs(["Couldn't attach your resume"]);
  }
  if (total.openQuestions.length) {
    if (!s.allowAI) return needs([`${total.openQuestions.length} open question${total.openQuestions.length === 1 ? "" : "s"} to answer (AI answers are off for auto-apply)`]);
    const r = await answerQuestions(s.app, tab.id, job, total.openQuestions);
    if (r.yourself.length) return needs(r.yourself.slice(0, 3).map((q) => `Answer yourself: ${q.slice(0, 80)}`));
    if (r.toCheck) return needs([`${r.toCheck} AI answer${r.toCheck === 1 ? "" : "s"} mention something not on your resume: check ${r.toCheck === 1 ? "it" : "them"}`]);
  }
  if (total.needsYou.length) return needs([...new Set(total.needsYou)].slice(0, 4).map((q) => `Needs you: ${q}`));

  // 3. Safety check, in the frame that holds the form.
  await sleep(800);
  const checks = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: () => (self.JobMatchCheckSubmit ? self.JobMatchCheckSubmit() : null) });
  const withForm = checks.filter((c) => c.result?.hasForm);
  if (withForm.length !== 1) return needs([withForm.length ? "More than one form on the page" : "Couldn't find the application form"]);
  const { frameId, result } = withForm[0];
  // A bot check anywhere on the page (often in its own frame) counts too.
  const botAnywhere = checks.some((c) => c.result?.reasons?.some((r) => r.includes("CAPTCHA")));
  if (!result.ok || botAnywhere) return needs([...new Set([...(result.reasons || []), ...(botAnywhere ? ["The page has a CAPTCHA or bot check"] : [])])]);

  // 4. Countdown (shown on JobMatch, with Cancel).
  await updateItem(i, { status: "countdown", until: Date.now() + COUNTDOWN_MS });
  while (Date.now() < (await autoState()).items[i].until) {
    await sleep(500);
    s = await autoState();
    if (s.stop || s.items[i].status !== "countdown") return; // cancelled or stopped
  }

  // 5. Submit and look for a confirmation.
  await updateItem(i, { status: "submitting", until: null });
  const clicked = await chrome.scripting.executeScript({ target: { tabId: tab.id, frameIds: [frameId] }, func: () => (self.JobMatchSubmit ? self.JobMatchSubmit() : false) });
  if (!clicked[0]?.result) return needs(["Couldn't press the Submit button"]);
  let outcome = "waiting";
  for (let k = 0; k < 20 && outcome === "waiting"; k++) {
    await sleep(1000);
    try {
      // After a page change the helpers are gone: put them back first.
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["submitcheck.js"] }).catch(() => {});
      const results = await runInFrames(tab.id, () => (self.JobMatchSubmitResult ? self.JobMatchSubmitResult() : null));
      if (results.some((r) => r.result === "confirmed")) outcome = "confirmed";
      else if (k >= 4 && results.some((r) => r.result === "errors")) outcome = "errors";
    } catch {
      /* the page is changing: try again */
    }
  }
  if (outcome !== "confirmed") {
    return needs([outcome === "errors" ? "The site showed an error after Submit: check the tab" : "Submitted, but no confirmation appeared: check the tab before marking it applied"]);
  }

  // 6. Saved to Applications (the server records the resume used), and the tab is closed.
  const [source, ...rest] = (job.id || "").split(":");
  await api(s.app, "/applications", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ company: job.company, title: job.title, url: job.url, source: rest.length ? source : "manual", externalId: rest.join(":") || undefined, status: "applied" }),
  }).catch(() => {});
  await updateItem(i, { status: "submitted", reasons: [] });
  await chrome.tabs.remove(tab.id).catch(() => {});
}
