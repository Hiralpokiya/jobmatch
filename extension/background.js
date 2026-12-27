// Clicking the toolbar icon opens the side panel (instead of a small popup).
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
