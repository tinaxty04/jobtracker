const parser = window.JobTrackerParser;

const els = {
  autoSave: document.querySelector("#autoSave"),
  scanEverywhere: document.querySelector("#scanEverywhere"),
  accounts: document.querySelector("#accounts"),
  scanDomains: document.querySelector("#scanDomains"),
  statuses: document.querySelector("#statuses"),
  save: document.querySelector("#save"),
  reset: document.querySelector("#reset"),
  exportJson: document.querySelector("#exportJson"),
  importJson: document.querySelector("#importJson"),
  message: document.querySelector("#message")
};

let applications = {};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  await load();
  els.save.addEventListener("click", save);
  els.reset.addEventListener("click", reset);
  els.exportJson.addEventListener("click", exportBackup);
  els.importJson.addEventListener("change", importBackup);
}

async function load() {
  const stored = await chrome.storage.local.get(["jobTrackerRules", "jobTrackerSettings", "jobTrackerApplications"]);
  const rules = { ...parser.DEFAULT_RULES, ...(stored.jobTrackerRules || {}) };
  const settings = {
    activeAccount: rules.accounts[0] || "Personal",
    scanEverywhere: false,
    autoSave: true,
    ...(stored.jobTrackerSettings || {})
  };
  applications = stored.jobTrackerApplications || {};

  els.autoSave.checked = settings.autoSave !== false;
  els.scanEverywhere.checked = Boolean(settings.scanEverywhere);
  els.accounts.value = (rules.accounts || []).join("\n");
  els.scanDomains.value = (rules.scanDomains || []).join("\n");
  els.statuses.value = JSON.stringify(rules.statuses || [], null, 2);
}

async function save() {
  try {
    const accounts = lines(els.accounts.value);
    const scanDomains = lines(els.scanDomains.value).map((domain) => domain.replace(/^https?:\/\//, "").replace(/\/.*$/, ""));
    const statuses = JSON.parse(els.statuses.value);

    validateStatuses(statuses);

    const previous = await chrome.storage.local.get(["jobTrackerSettings"]);
    const settings = {
      ...(previous.jobTrackerSettings || {}),
      activeAccount: accounts.includes(previous.jobTrackerSettings?.activeAccount) ? previous.jobTrackerSettings.activeAccount : accounts[0],
      autoSave: els.autoSave.checked,
      scanEverywhere: els.scanEverywhere.checked
    };

    await chrome.storage.local.set({
      jobTrackerRules: { accounts, scanDomains, statuses },
      jobTrackerSettings: settings
    });
    showMessage("Settings saved.");
  } catch (error) {
    showMessage(`Could not save: ${error.message}`, true);
  }
}

async function reset() {
  await chrome.storage.local.set({ jobTrackerRules: parser.DEFAULT_RULES });
  await load();
  showMessage("Defaults restored.");
}

async function exportBackup() {
  const stored = await chrome.storage.local.get(["jobTrackerRules", "jobTrackerSettings", "jobTrackerApplications"]);
  const blob = new Blob([JSON.stringify(stored, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({ url, filename: "job-tracker-backup.json", saveAs: true });
}

async function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const backup = JSON.parse(await file.text());
    await chrome.storage.local.set({
      jobTrackerRules: backup.jobTrackerRules || parser.DEFAULT_RULES,
      jobTrackerSettings: backup.jobTrackerSettings || { activeAccount: "Personal", autoSave: true, scanEverywhere: false },
      jobTrackerApplications: backup.jobTrackerApplications || {}
    });
    await load();
    showMessage("Backup imported.");
  } catch (error) {
    showMessage(`Import failed: ${error.message}`, true);
  } finally {
    event.target.value = "";
  }
}

function lines(value) {
  return String(value || "")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function validateStatuses(statuses) {
  if (!Array.isArray(statuses) || !statuses.length) throw new Error("Status rules must be a non-empty array.");
  for (const status of statuses) {
    if (!status.id || !status.label || !Array.isArray(status.patterns) || !status.patterns.length) {
      throw new Error("Each status needs id, label, and patterns.");
    }
  }
}

function showMessage(text, isError = false) {
  els.message.textContent = text;
  els.message.style.color = isError ? "#9a3412" : "#27513f";
}
