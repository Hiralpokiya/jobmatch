// Clicking the toolbar icon opens the side panel (instead of a small popup).
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
// Quick Apply and the apply queue (see autoapply.js).
importScripts("queue.js", "autoapply.js", "autosubmit.js");
