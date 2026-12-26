// The popup: loads your profile from JobMatch, then fills the current tab's form when you click.
const API = "http://127.0.0.1:4000/api/profile";
const $ = (id) => document.getElementById(id);
let profile = null;

function showError(text) {
  $("error").textContent = text;
  $("error").hidden = false;
}

function fillList(boxId, listId, items) {
  $(listId).replaceChildren(...items.map((t) => Object.assign(document.createElement("li"), { textContent: t })));
  $(boxId).hidden = items.length === 0;
}

async function loadProfile() {
  try {
    const res = await fetch(API);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    profile = await res.json();
  } catch {
    $("who").textContent = "Not connected";
    return showError("Can't reach JobMatch. Start the server (cd ~/jobmatch/server && npm run dev), then reopen this popup.");
  }
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ");
  if (!name || !profile.email) {
    $("who").textContent = "Profile is empty";
    return showError("Fill in your profile first: click Edit profile below.");
  }
  $("who").textContent = `${name} · ${profile.email}`;
  $("fill").disabled = false;
}

$("fill").addEventListener("click", async () => {
  $("fill").disabled = true;
  $("error").hidden = true;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !/^https?:/.test(tab.url || "")) throw new Error("Open a job application page first.");
    // Load the matching rules + filler into the page, then run it with your profile.
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ["fields.js", "autofill.js"] });
    const runs = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true }, // some forms (Greenhouse, Workday) live inside an iframe
      func: (p) => (self.JobMatchAutofill ? self.JobMatchAutofill(p) : null),
      args: [profile],
    });
    // Combine the results from every frame on the page
    const total = { filled: [], needsYou: [], skippedPersonal: [] };
    for (const r of runs) {
      if (!r.result) continue;
      for (const k of Object.keys(total)) total[k].push(...r.result[k]);
    }
    const unique = (a) => [...new Set(a)];
    $("filled-title").textContent = total.filled.length
      ? `Filled ${total.filled.length} field${total.filled.length === 1 ? "" : "s"} (outlined in green)`
      : "Didn't find any fields it recognises on this page";
    fillList("filled-box", "filled", unique(total.filled));
    $("filled-box").hidden = false;
    fillList("needs-box", "needs", unique(total.needsYou));
    fillList("personal-box", "personal", unique(total.skippedPersonal));
    $("result").hidden = false;
  } catch (err) {
    showError(err.message || String(err));
  } finally {
    $("fill").disabled = false;
  }
});

loadProfile();
