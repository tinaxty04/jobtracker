const parser = window.JobTrackerParser;

const state = {
  applications: {},
  rules: parser.DEFAULT_RULES,
  settings: {}
};

const els = {
  summary: document.querySelector("#summary"),
  scanNow: document.querySelector("#scanNow"),
  activeAccount: document.querySelector("#activeAccount"),
  statusFilter: document.querySelector("#statusFilter"),
  gmailLookback: document.querySelector("#gmailLookback"),
  pullGmail: document.querySelector("#pullGmail"),
  addManual: document.querySelector("#addManual"),
  sendWebapp: document.querySelector("#sendWebapp"),
  openWebapp: document.querySelector("#openWebapp"),
  openOptions: document.querySelector("#openOptions"),
  manualForm: document.querySelector("#manualForm"),
  companyInput: document.querySelector("#companyInput"),
  roleInput: document.querySelector("#roleInput"),
  statusInput: document.querySelector("#statusInput"),
  emptyState: document.querySelector("#emptyState"),
  applicationList: document.querySelector("#applicationList")
};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  await loadState();
  renderControls();
  renderApplications();
  bindEvents();
}

function bindEvents() {
  els.scanNow.addEventListener("click", scanCurrentTab);
  els.pullGmail.addEventListener("click", pullGmail);
  els.activeAccount.addEventListener("change", saveActiveAccount);
  els.gmailLookback.addEventListener("change", saveGmailLookback);
  els.statusFilter.addEventListener("change", renderApplications);
  els.addManual.addEventListener("click", () => {
    els.manualForm.hidden = !els.manualForm.hidden;
    if (!els.manualForm.hidden) els.companyInput.focus();
  });
  els.manualForm.addEventListener("submit", saveManualApplication);
  els.sendWebapp.addEventListener("click", sendToWebapp);
  els.openWebapp.addEventListener("click", () => chrome.tabs.create({ url: "http://localhost:4173" }));
  els.openOptions.addEventListener("click", () => chrome.runtime.openOptionsPage());
}

async function loadState() {
  const stored = await chrome.storage.local.get(["jobTrackerApplications", "jobTrackerRules", "jobTrackerSettings"]);
  state.applications = stored.jobTrackerApplications || {};
  state.rules = { ...parser.DEFAULT_RULES, ...(stored.jobTrackerRules || {}) };
  state.settings = {
    activeAccount: "Personal",
    scanEverywhere: false,
    autoSave: true,
    gmailLookbackMonths: 6,
    ...(stored.jobTrackerSettings || {})
  };
}

function renderControls() {
  els.activeAccount.innerHTML = "";
  for (const account of state.rules.accounts || ["Personal"]) {
    const option = new Option(account, account);
    option.selected = account === state.settings.activeAccount;
    els.activeAccount.append(option);
  }

  const currentFilter = els.statusFilter.value || "all";
  els.statusFilter.innerHTML = '<option value="all">All statuses</option>';
  for (const status of state.rules.statuses) {
    els.statusFilter.append(new Option(status.label, status.id));
  }
  els.statusFilter.value = currentFilter;

  els.statusInput.innerHTML = "";
  for (const status of state.rules.statuses) {
    els.statusInput.append(new Option(status.label, status.id));
  }
  els.gmailLookback.value = String(state.settings.gmailLookbackMonths || 6);
}

function renderApplications() {
  const applications = Object.values(state.applications)
    .filter((app) => els.statusFilter.value === "all" || app.status === els.statusFilter.value)
    .sort((a, b) => new Date(b.lastSeenAt || 0) - new Date(a.lastSeenAt || 0));

  els.summary.textContent = applications.length === 1 ? "1 tracked application" : `${applications.length} tracked applications`;
  els.emptyState.hidden = applications.length > 0;
  els.applicationList.innerHTML = "";

  for (const application of applications) {
    els.applicationList.append(renderCard(application));
  }
}

function renderCard(application) {
  const card = document.createElement("article");
  card.className = "applicationCard";

  const events = (application.events || [])
    .slice()
    .sort((a, b) => new Date(a.date) - new Date(b.date))
    .map((event) => `<li>${escapeHtml(event.label)} · ${formatDate(event.date)}</li>`)
    .join("");

  card.innerHTML = `
    <div class="cardHeader">
      <div>
        <h2 class="company">${escapeHtml(application.company || "Unknown company")}</h2>
        <div class="role">${escapeHtml(application.role || "Unknown role")}</div>
      </div>
      <span class="status">${escapeHtml(application.statusLabel || application.status)}</span>
    </div>
    <div class="meta">
      <span>${escapeHtml(application.account || "Unassigned")}</span>
      <span>${escapeHtml(application.sourceHost || "")}</span>
      <span>${application.confidence || 0}% confidence</span>
    </div>
    <ol class="events">${events}</ol>
  `;
  return card;
}

async function scanCurrentTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  await chrome.tabs.sendMessage(tab.id, { type: "JOB_TRACKER_SCAN_NOW" }).catch(async () => {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["src/parser.js", "src/content.js"]
    });
    await chrome.tabs.sendMessage(tab.id, { type: "JOB_TRACKER_SCAN_NOW" });
  });
  await wait(250);
  await loadState();
  renderApplications();
}

async function pullGmail() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  await chrome.tabs.sendMessage(tab.id, {
    type: "JOB_TRACKER_GMAIL_PULL",
    lookbackMonths: Number(els.gmailLookback.value || 6)
  }).catch(async () => {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["src/parser.js", "src/content.js"]
    });
    await chrome.tabs.sendMessage(tab.id, {
      type: "JOB_TRACKER_GMAIL_PULL",
      lookbackMonths: Number(els.gmailLookback.value || 6)
    });
  });
  await wait(700);
  await loadState();
  renderApplications();
}

async function saveActiveAccount() {
  state.settings.activeAccount = els.activeAccount.value;
  await chrome.storage.local.set({ jobTrackerSettings: state.settings });
}

async function saveGmailLookback() {
  state.settings.gmailLookbackMonths = Number(els.gmailLookback.value || 6);
  await chrome.storage.local.set({ jobTrackerSettings: state.settings });
}

async function sendToWebapp() {
  await loadState();
  const payload = btoa(unescape(encodeURIComponent(JSON.stringify(Object.values(state.applications)))));
  await chrome.tabs.create({ url: `http://localhost:4173/#extensionImport=${payload}` });
}

async function saveManualApplication(event) {
  event.preventDefault();
  const status = state.rules.statuses.find((item) => item.id === els.statusInput.value) || state.rules.statuses[0];
  const now = new Date().toISOString();
  const application = {
    id: parser.stableId(els.companyInput.value, els.roleInput.value),
    company: els.companyInput.value.trim(),
    role: els.roleInput.value.trim(),
    account: state.settings.activeAccount || "Unassigned",
    sourceHost: "manual",
    sourceUrl: "",
    sourceTitle: "Manual entry",
    status: status.id,
    statusLabel: status.label,
    confidence: 100,
    lastSeenAt: now,
    events: [{ type: status.id, label: status.label, date: now, sourceUrl: "", sourceTitle: "Manual entry", matchedPattern: "manual" }]
  };

  state.applications[application.id] = parser.mergeApplication(state.applications[application.id], application);
  await chrome.storage.local.set({ jobTrackerApplications: state.applications });
  els.manualForm.reset();
  els.manualForm.hidden = true;
  renderApplications();
}

function exportCsv() {
  const rows = [["Company", "Role", "Account", "Current Status", "Latest Date", "All Events", "Source"]];
  for (const app of Object.values(state.applications)) {
    const events = (app.events || []).map((event) => `${event.label} ${formatDate(event.date)}`).join("; ");
    rows.push([
      app.company,
      app.role,
      app.account,
      app.statusLabel,
      formatDate(app.lastSeenAt),
      events,
      app.sourceUrl || app.sourceHost
    ]);
  }
  const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  chrome.downloads.download({ url, filename: "job-applications.csv", saveAs: true });
}

function csvCell(value) {
  return `"${String(value || "").replace(/"/g, '""')}"`;
}

function formatDate(value) {
  if (!value) return "";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
