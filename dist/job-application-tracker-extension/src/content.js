(function runJobTrackerContent() {
  const parser = window.JobTrackerParser;
  if (!parser) return;

  const STORAGE_KEYS = ["jobTrackerRules", "jobTrackerSettings"];

  function getStorage(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }

  function sendMessage(message) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(message, (response) => resolve(response));
    });
  }

  async function scanPage(reason = "auto") {
    const stored = await getStorage(STORAGE_KEYS);
    const rules = { ...parser.DEFAULT_RULES, ...(stored.jobTrackerRules || {}) };
    const settings = stored.jobTrackerSettings || {};
    const host = location.host;

    if (!settings.scanEverywhere && !parser.shouldScanHost(host, rules)) return;

    const snapshot = {
      url: location.href,
      title: document.title,
      text: document.body ? document.body.innerText.slice(0, 60000) : "",
      account: settings.activeAccount || "Unassigned",
      detectedAt: new Date().toISOString(),
      reason
    };
    const applications = parser.parsePageSnapshots(snapshot, rules);
    if (!applications.length) return;

    await sendMessage({ type: "JOB_TRACKER_APPLICATIONS_DETECTED", applications });
  }

  function startGmailPull(lookbackMonths) {
    if (location.host !== "mail.google.com") return scanPage("gmail-pull");
    const query = [
      `newer_than:${lookbackMonths}m`,
      "(application OR applied OR assessment OR interview OR rejection OR unfortunately OR offer)",
      "(intern OR \"new grad\" OR engineer OR developer)"
    ].join(" ");
    const target = `${location.origin}/mail/u/0/#search/${encodeURIComponent(query)}`;
    if (location.href !== target) {
      location.href = target;
      setTimeout(() => scanPage("gmail-pull-search"), 2500);
      return Promise.resolve();
    }
    return scanPage("gmail-pull-search");
  }

  let timer;
  function scheduleScan(reason) {
    clearTimeout(timer);
    timer = setTimeout(() => scanPage(reason), 900);
  }

  scheduleScan("load");

  const observer = new MutationObserver(() => scheduleScan("page-change"));
  if (document.body) {
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === "JOB_TRACKER_SCAN_NOW") {
      scanPage("manual").then(() => sendResponse({ ok: true }));
      return true;
    }
    if (message && message.type === "JOB_TRACKER_GMAIL_PULL") {
      startGmailPull(message.lookbackMonths || 6).then(() => sendResponse({ ok: true }));
      return true;
    }
    return false;
  });
})();
