// Runs on the JobMatch website only. Lets the page ask the extension to open and fill applications
// ("Apply" and "Apply to N"), and tells the page the extension is installed.
(function () {
  const VERSION = chrome.runtime.getManifest().version;
  document.documentElement.dataset.jobmatchExtension = VERSION;

  const reply = (id, body) => window.postMessage({ source: "jobmatch-ext", id, ...body }, location.origin);

  window.addEventListener("message", (event) => {
    // Only messages from this page itself (not from frames or other sites).
    if (event.source !== window || event.origin !== location.origin) return;
    const m = event.data;
    if (!m || m.source !== "jobmatch-app" || typeof m.id !== "string") return;
    const ALLOWED = ["status", "apply", "autoStart", "autoStatus", "autoCancel", "autoStop", "autoOpen", "autoClear"];
    if (!ALLOWED.includes(m.type)) return;
    chrome.runtime.sendMessage({ type: m.type, jobs: m.jobs, index: m.index, allowAI: m.allowAI === true, app: location.origin }, (res) => {
      if (chrome.runtime.lastError) return reply(m.id, { ok: false, error: chrome.runtime.lastError.message });
      reply(m.id, res || { ok: false, error: "No answer from the extension" });
    });
  });
})();
