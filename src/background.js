importScripts("parser.js");

chrome.runtime.onInstalled.addListener(async () => {
  const stored = await chrome.storage.local.get(["jobTrackerRules", "jobTrackerSettings", "jobTrackerApplications"]);
  if (!stored.jobTrackerRules) {
    await chrome.storage.local.set({ jobTrackerRules: JobTrackerParser.DEFAULT_RULES });
  }
  if (!stored.jobTrackerSettings) {
    await chrome.storage.local.set({
      jobTrackerSettings: {
        activeAccount: "Personal",
        scanEverywhere: false,
        autoSave: true,
        gmailLookbackMonths: 6,
        dailyScanReminder: true
      }
    });
  }
  if (!stored.jobTrackerApplications) {
    await chrome.storage.local.set({ jobTrackerApplications: {} });
  }
  scheduleDailyNoonReminder();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !["JOB_TRACKER_APPLICATION_DETECTED", "JOB_TRACKER_APPLICATIONS_DETECTED"].includes(message.type)) return false;

  saveDetectedApplications(message.applications || [message.application])
    .then((applications) => sendResponse({ ok: true, applications }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== "jobTrackerDailyNoon") return;
  const stored = await chrome.storage.local.get(["jobTrackerSettings"]);
  if (stored.jobTrackerSettings?.dailyScanReminder === false) return;
  chrome.notifications.create("jobTrackerDailyNoon", {
    type: "basic",
    iconUrl: "src/icon.svg",
    title: "JobTracker daily email check",
    message: "Click to open a Gmail job-update search, then run Pull Gmail to capture OAs, rejections, and interviews."
  });
});

chrome.notifications.onClicked.addListener(async (notificationId) => {
  if (notificationId !== "jobTrackerDailyNoon") return;
  const stored = await chrome.storage.local.get(["jobTrackerSettings"]);
  const months = stored.jobTrackerSettings?.gmailLookbackMonths || 6;
  const query = encodeURIComponent(`newer_than:${months}m (application OR applied OR assessment OR interview OR rejection OR unfortunately OR offer) (intern OR "new grad" OR engineer OR developer)`);
  await chrome.tabs.create({ url: `https://mail.google.com/mail/u/0/#search/${query}` });
});

async function saveDetectedApplications(incoming) {
  const saved = [];
  for (const application of incoming.filter(Boolean)) {
    saved.push(await saveDetectedApplication(application));
  }
  return saved;
}

async function saveDetectedApplication(application) {
  const stored = await chrome.storage.local.get(["jobTrackerApplications", "jobTrackerSettings"]);
  const settings = stored.jobTrackerSettings || {};
  if (settings.autoSave === false) return application;

  const applications = stored.jobTrackerApplications || {};
  const previous = applications[application.id];
  applications[application.id] = JobTrackerParser.mergeApplication(previous, application);
  await chrome.storage.local.set({ jobTrackerApplications: applications });
  return applications[application.id];
}

function scheduleDailyNoonReminder() {
  const now = new Date();
  const noon = new Date();
  noon.setHours(12, 0, 0, 0);
  if (noon <= now) noon.setDate(noon.getDate() + 1);
  chrome.alarms.create("jobTrackerDailyNoon", {
    when: noon.getTime(),
    periodInMinutes: 24 * 60
  });
}
