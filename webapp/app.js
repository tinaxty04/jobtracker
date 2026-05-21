const storeKey = "jobtracker.webapp.v1";

const statusLabels = {
  applied: "Applied",
  oa: "OA",
  interview: "Interview",
  round_1: "1st round",
  round_2: "2nd round",
  round_3: "3rd round",
  round_4: "4th round",
  round_5: "5th round",
  round_6: "6th round",
  no_response: "No response",
  rejected: "Rejected",
  offer: "Offer",
  accepted: "Accepted",
  declined: "Declined",
  withdrew: "Withdrew"
};

const state = loadState();

const els = {
  applicationForm: document.querySelector("#applicationForm"),
  company: document.querySelector("#company"),
  role: document.querySelector("#role"),
  status: document.querySelector("#status"),
  date: document.querySelector("#date"),
  sourceUrl: document.querySelector("#sourceUrl"),
  jobDescription: document.querySelector("#jobDescription"),
  metricTotal: document.querySelector("#metricTotal"),
  metricInterviews: document.querySelector("#metricInterviews"),
  metricOa: document.querySelector("#metricOa"),
  metricNoResponse: document.querySelector("#metricNoResponse"),
  metricRejected: document.querySelector("#metricRejected"),
  chartWindow: document.querySelector("#chartWindow"),
  waveChart: document.querySelector("#waveChart"),
  applicationSearch: document.querySelector("#applicationSearch"),
  applicationList: document.querySelector("#applicationList"),
  appTabs: document.querySelectorAll("[data-app-tab]"),
  linkFinder: document.querySelector("#linkFinder"),
  targetKeywords: document.querySelector("#targetKeywords"),
  targetLocation: document.querySelector("#targetLocation"),
  targetCountry: document.querySelector("#targetCountry"),
  targetYoe: document.querySelector("#targetYoe"),
  datePosted: document.querySelector("#datePosted"),
  agentStatus: document.querySelector("#agentStatus"),
  refreshRecommendations: document.querySelector("#refreshRecommendations"),
  customSources: document.querySelector("#customSources"),
  recommendationList: document.querySelector("#recommendationList"),
  resumeUpload: document.querySelector("#resumeUpload"),
  resumeText: document.querySelector("#resumeText"),
  pastGptLink: document.querySelector("#pastGptLink"),
  saveResume: document.querySelector("#saveResume"),
  chatHistory: document.querySelector("#chatHistory"),
  chatForm: document.querySelector("#chatForm"),
  chatInput: document.querySelector("#chatInput"),
  exportData: document.querySelector("#exportData"),
  importData: document.querySelector("#importData"),
  pageViews: document.querySelectorAll(".pageView"),
  navLinks: document.querySelectorAll("nav a"),
  profileName: document.querySelector("#profileName"),
  profileEmail: document.querySelector("#profileEmail"),
  googleSignin: document.querySelector("#googleSignin"),
  gmailStatus: document.querySelector("#gmailStatus"),
  gmailApiLookback: document.querySelector("#gmailApiLookback"),
  connectGmail: document.querySelector("#connectGmail"),
  syncGmail: document.querySelector("#syncGmail"),
  requestNotifications: document.querySelector("#requestNotifications"),
  clearData: document.querySelector("#clearData")
};

init();

function init() {
  importExtensionPayloadFromHash();
  els.date.value = new Date().toISOString().slice(0, 10);
  els.resumeText.value = state.resumeText || "";
  els.pastGptLink.value = state.pastGptLink || "";
  els.targetKeywords.value = state.preferences.keywords || "";
  els.targetLocation.value = state.preferences.location || "";
  els.targetCountry.value = state.preferences.country || "United States";
  els.targetYoe.value = state.preferences.yoe || "Intern/New grad";
  els.datePosted.value = state.preferences.datePosted || "7";
  els.customSources.value = state.preferences.customSources || "";
  els.gmailApiLookback.value = String(state.preferences.gmailApiLookback || "6");
  renderProfile();
  routePage();
  bindEvents();
  render();
  refreshGmailStatus();
  askForAlertsOnce();
  pollAgentAlerts();
  setInterval(pollAgentAlerts, 60 * 1000);
}

function bindEvents() {
  els.applicationForm.addEventListener("submit", addApplication);
  els.applicationSearch.addEventListener("input", renderApplications);
  els.appTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      state.applicationTab = tab.dataset.appTab;
      saveState();
      renderApplications();
    });
  });
  els.chartWindow.addEventListener("change", drawWaveChart);
  els.refreshRecommendations.addEventListener("click", refreshRecommendations);
  els.saveResume.addEventListener("click", saveResume);
  els.resumeUpload.addEventListener("change", readResumeFile);
  els.chatForm.addEventListener("submit", sendChat);
  els.exportData.addEventListener("click", exportData);
  els.importData.addEventListener("change", importData);
  els.connectGmail.addEventListener("click", connectGmail);
  els.googleSignin.addEventListener("click", signInWithGoogle);
  els.syncGmail.addEventListener("click", syncGmail);
  els.gmailApiLookback.addEventListener("change", savePreferences);
  els.requestNotifications.addEventListener("click", requestNotifications);
  els.clearData.addEventListener("click", clearData);
  for (const input of [els.targetKeywords, els.targetLocation, els.targetCountry, els.targetYoe, els.datePosted, els.customSources]) {
    input.addEventListener("change", savePreferences);
  }
  window.addEventListener("hashchange", routePage);
}

function routePage() {
  const requested = location.hash.replace("#", "").split("=")[0] || "dashboard";
  const page = ["dashboard", "applications", "recommendations", "resume", "settings"].includes(requested) ? requested : "dashboard";
  els.pageViews.forEach((view) => view.classList.toggle("active", view.id === page));
  els.navLinks.forEach((link) => link.classList.toggle("active", link.getAttribute("href") === `#${page}`));
  if (page === "dashboard") requestAnimationFrame(drawWaveChart);
}

function renderProfile() {
  els.profileName.textContent = state.profile?.name || "Guest profile";
  els.profileEmail.textContent = state.profile?.email || "Sign in to save a profile";
  els.googleSignin.textContent = state.profile?.email ? "Signed in" : "Sign in with Google";
}

function addApplication(event) {
  event.preventDefault();
  const app = {
    id: stableId(`${els.company.value}|${els.role.value}`),
    company: els.company.value.trim(),
    role: els.role.value.trim(),
    status: els.status.value,
    date: els.date.value,
    sourceUrl: els.sourceUrl.value.trim(),
    jobDescription: els.jobDescription.value.trim(),
    dateApplied: els.status.value === "applied" ? els.date.value : "",
    nextAction: deriveNextAction(els.status.value, els.jobDescription.value),
    events: [{ type: els.status.value, label: statusLabels[els.status.value], date: els.date.value, sourceUrl: els.sourceUrl.value.trim() }]
  };
  const existing = state.applications.find((item) => item.id === app.id);
  if (existing) {
    existing.status = app.status;
    existing.date = app.date;
    existing.sourceUrl = app.sourceUrl || existing.sourceUrl;
    existing.jobDescription = app.jobDescription || existing.jobDescription || "";
    existing.nextAction = app.nextAction || existing.nextAction || "";
    existing.dateApplied = existing.dateApplied || app.dateApplied || existing.date;
    existing.events.push(app.events[0]);
  } else {
    state.applications.push(app);
  }
  saveState();
  syncAgentState();
  els.applicationForm.reset();
  els.date.value = new Date().toISOString().slice(0, 10);
  render();
}

function render() {
  renderMetrics();
  drawWaveChart();
  renderApplications();
  renderLinks();
  renderRecommendations();
  renderChat();
}

function renderMetrics() {
  els.metricTotal.textContent = state.applications.length;
  els.metricInterviews.textContent = state.applications.filter((app) => isRoundStatus(app.status)).length;
  els.metricOa.textContent = countStatus("oa");
  els.metricNoResponse.textContent = countStatus("no_response") + countStatus("applied");
  els.metricRejected.textContent = countStatus("rejected");
}

function countStatus(status) {
  return state.applications.filter((app) => app.status === status).length;
}

function drawWaveChart() {
  const canvas = els.waveChart;
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (els.chartWindow.value === "timeline") {
    drawTimelineChart(ctx, width, height);
    return;
  }
  drawFlowChart(ctx, width, height);
}

function drawFlowChart(ctx, width, height) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  const total = Math.max(1, state.applications.length);
  const counts = {
    applications: total,
    rejected: countStatus("rejected"),
    no_response: countStatus("no_response") + countStatus("applied"),
    oa: countStatus("oa"),
    round_1: countStatus("round_1") + countStatus("interview"),
    round_2: countStatus("round_2"),
    round_3: countStatus("round_3"),
    round_4: countStatus("round_4"),
    round_5: countStatus("round_5"),
    round_6: countStatus("round_6"),
    withdrew: countStatus("withdrew"),
    offer: countStatus("offer"),
    declined: countStatus("declined"),
    accepted: countStatus("accepted")
  };

  const maxNode = Math.max(total, counts.no_response, counts.rejected, counts.round_1, 1);
  const scale = Math.min(6.1, 340 / maxNode);
  const nodeWidth = 30;
  const minHeight = 12;

  const nodes = {
    applications: node("applications", "Applications", counts.applications, 120, 190, "#18a27b"),
    rejected: node("rejected", "Rejected", counts.rejected, 430, 70, "#7b71b8"),
    no_response: node("no_response", "No response", counts.no_response, 1130, 178, "#e91e8f"),
    oa: node("oa", "OA", counts.oa, 255, 344, "#ef7d24"),
    round_1: node("round_1", "1st round", counts.round_1, 310, 380, "#ef7d24"),
    round_2: node("round_2", "2nd round", counts.round_2, 455, 420, "#65ae2f"),
    round_3: node("round_3", "3rd round", counts.round_3, 610, 456, "#b9891c"),
    round_4: node("round_4", "4th round", counts.round_4, 760, 478, "#666e73"),
    round_5: node("round_5", "5th round", counts.round_5, 910, 492, "#e07012"),
    round_6: node("round_6", "6th round", counts.round_6, 1045, 404, "#6d63a6"),
    withdrew: node("withdrew", "Withdrew", counts.withdrew, 1010, 338, "#e4ae00"),
    offer: node("offer", "Offer", counts.offer, 900, 420, "#20a885"),
    declined: node("declined", "Declined", counts.declined, 1045, 458, "#e91e8f"),
    accepted: node("accepted", "Accepted", counts.accepted, 1045, 500, "#87b94e")
  };

  const outgoing = [
    flow("applications", "rejected", counts.rejected, "#b8b4d9", 0.7),
    flow("applications", "no_response", counts.no_response, "#ec8fc3", 0.82),
    flow("applications", "oa", counts.oa, "#f2b47b", 0.72),
    flow("oa", "round_1", counts.round_1 || counts.oa, "#ef7d24", 0.7),
    flow("round_1", "round_2", counts.round_2, "#a6cf86", 0.72),
    flow("round_1", "withdrew", counts.withdrew, "#efcf60", 0.58),
    flow("round_1", "no_response", Math.max(0, counts.no_response - countStatus("applied")), "#ec8fc3", 0.58),
    flow("round_2", "round_3", counts.round_3, "#cbb484", 0.66),
    flow("round_2", "no_response", Math.max(0, counts.no_response > 0 ? Math.floor(counts.no_response * 0.08) : 0), "#ec8fc3", 0.46),
    flow("round_3", "round_4", counts.round_4, "#d6d0cb", 0.66),
    flow("round_3", "offer", counts.offer, "#8ed4bf", 0.68),
    flow("round_4", "round_5", counts.round_5, "#f1b574", 0.62),
    flow("round_4", "offer", counts.offer, "#8ed4bf", 0.48),
    flow("round_5", "round_6", counts.round_6, "#c6c2df", 0.62),
    flow("round_5", "withdrew", counts.withdrew, "#efcf60", 0.5),
    flow("round_6", "offer", counts.offer, "#8ed4bf", 0.55),
    flow("offer", "accepted", counts.accepted, "#b6d889", 0.72),
    flow("offer", "declined", counts.declined, "#ec8fc3", 0.72)
  ].filter((item) => item.value > 0);

  for (const item of outgoing) drawRibbon(ctx, nodes[item.from], nodes[item.to], Math.max(3, item.value * scale), item.color, item.alpha);
  Object.values(nodes)
    .filter((item) => item.value > 0 || item.id === "applications")
    .forEach((item) => drawNode(ctx, item));

  function node(id, label, value, x, y, color) {
    const h = Math.max(minHeight, value * scale);
    return { id, label, value, x, y, width: nodeWidth, height: h, color };
  }

  function flow(from, to, value, color, alpha) {
    return { from, to, value, color, alpha };
  }
}

function drawNode(ctx, node) {
  const top = node.y - node.height / 2;
  ctx.fillStyle = node.color;
  ctx.fillRect(node.x, top, node.width, node.height);

  const labelRight = node.x < 220 || node.x > 1000 || node.id !== "applications";
  const labelX = labelRight ? node.x + node.width + 12 : node.x - 10;
  const align = labelRight ? "left" : "right";
  ctx.textAlign = align;
  ctx.fillStyle = "#0d1216";
  ctx.font = "30px Inter, system-ui, sans-serif";
  ctx.fillText(String(node.value), labelX, node.y - 4);
  ctx.fillStyle = "#3f4a51";
  ctx.font = "14px Inter, system-ui, sans-serif";
  ctx.fillText(node.label, labelX, node.y + 19);
}

function drawRibbon(ctx, from, to, thickness, color, alpha) {
  const startX = from.x + from.width;
  const startY = from.y;
  const endX = to.x;
  const endY = to.y;
  const controlOffset = Math.max(80, Math.abs(endX - startX) * 0.5);
  const startTop = startY - thickness / 2;
  const startBottom = startY + thickness / 2;
  const endTop = endY - thickness / 2;
  const endBottom = endY + thickness / 2;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(startX, startTop);
  ctx.bezierCurveTo(startX + controlOffset, startTop, endX - controlOffset, endTop, endX, endTop);
  ctx.lineTo(endX, endBottom);
  ctx.bezierCurveTo(endX - controlOffset, endBottom, startX + controlOffset, startBottom, startX, startBottom);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawTimelineChart(ctx, width, height) {
  ctx.clearRect(0, 0, width, height);

  const days = 90;
  const today = new Date();
  const buckets = Array.from({ length: Math.min(days, 90) }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (Math.min(days, 90) - index - 1));
    return { date: date.toISOString().slice(0, 10), applied: 0, interview: 0, no_response: 0, rejected: 0 };
  });
  const bucketMap = new Map(buckets.map((bucket) => [bucket.date, bucket]));
  for (const app of state.applications) {
    const key = app.date || "";
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    if (app.status === "rejected") bucket.rejected += 1;
    else if (app.status === "no_response") bucket.no_response += 1;
    else if (app.status === "interview" || app.status === "oa" || isRoundStatus(app.status)) bucket.interview += 1;
    else bucket.applied += 1;
  }

  const max = Math.max(1, ...buckets.map((bucket) => bucket.applied + bucket.interview + bucket.no_response + bucket.rejected));
  drawGrid(ctx, width, height);
  drawWave(ctx, buckets, "applied", "#2f6b4f", width, height, max, 0);
  drawWave(ctx, buckets, "interview", "#386a8f", width, height, max, 22);
  drawWave(ctx, buckets, "no_response", "#b67a2a", width, height, max, 44);
  drawWave(ctx, buckets, "rejected", "#b2463e", width, height, max, 66);
}

function isRoundStatus(status) {
  return /^round_[1-6]$/.test(status) || status === "interview";
}

function drawGrid(ctx, width, height) {
  ctx.strokeStyle = "#e2e8e5";
  ctx.lineWidth = 1;
  for (let i = 1; i < 5; i += 1) {
    const y = (height / 5) * i;
    ctx.beginPath();
    ctx.moveTo(20, y);
    ctx.lineTo(width - 20, y);
    ctx.stroke();
  }
}

function drawWave(ctx, buckets, key, color, width, height, max, offset) {
  const pad = 36;
  const usableWidth = width - pad * 2;
  const base = height - 44 - offset;
  ctx.beginPath();
  buckets.forEach((bucket, index) => {
    const x = pad + (usableWidth * index) / Math.max(1, buckets.length - 1);
    const wave = Math.sin(index * 0.8) * 9;
    const y = base - (bucket[key] / max) * 160 + wave;
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineCap = "round";
  ctx.stroke();

  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, `${color}33`);
  gradient.addColorStop(1, `${color}00`);
  ctx.lineTo(width - pad, height - 30);
  ctx.lineTo(pad, height - 30);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();
}

function renderApplications() {
  const query = els.applicationSearch.value.toLowerCase();
  els.appTabs.forEach((tab) => tab.classList.toggle("active", tab.dataset.appTab === state.applicationTab));
  const apps = state.applications
    .filter((app) => applicationGroup(app) === state.applicationTab)
    .filter((app) => `${app.company} ${app.role} ${app.status} ${app.jobDescription || ""}`.toLowerCase().includes(query))
    .sort((a, b) => new Date(b.dateApplied || b.date || 0) - new Date(a.dateApplied || a.date || 0));

  els.applicationList.innerHTML = apps.length ? "" : `<div class="applicationCard">No ${state.applicationTab} applications yet.</div>`;
  for (const app of apps) {
    const card = document.createElement("article");
    card.className = "applicationCard";
    card.innerHTML = `
      <div class="cardTop">
        <div class="titleBlock">
          <strong>${escapeHtml(app.company)}</strong>
          <span>${escapeHtml(app.role)}</span>
        </div>
        <span class="pill ${app.status}">${statusLabels[app.status] || app.status}</span>
      </div>
      <div class="cardMeta">
        <span>${formatDate(app.date)}</span>
        <span>Applied ${formatDate(app.dateApplied || app.date)}</span>
        <span>${(app.events || []).length} events</span>
      </div>
      ${app.nextAction ? `<p class="nextAction">${escapeHtml(app.nextAction)}</p>` : ""}
      ${app.jobDescription ? `<p class="jobSnippet">${escapeHtml(app.jobDescription.slice(0, 220))}</p>` : ""}
      <div class="cardActions">
        ${app.sourceUrl ? `<a href="${escapeAttribute(app.sourceUrl)}" target="_blank" rel="noreferrer">Open source</a>` : ""}
        <a href="#" data-find-links="${escapeAttribute(app.id)}">Find job links</a>
        <a href="#resume" data-tailor="${escapeAttribute(app.id)}">Tailor resume</a>
        <a href="#" data-mark-no-response="${escapeAttribute(app.id)}">Mark no response</a>
      </div>
    `;
    els.applicationList.append(card);
  }
  els.applicationList.querySelectorAll("[data-find-links]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const app = state.applications.find((item) => item.id === link.dataset.findLinks);
      renderLinks(app);
    });
  });
  els.applicationList.querySelectorAll("[data-mark-no-response]").forEach((link) => {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      const app = state.applications.find((item) => item.id === link.dataset.markNoResponse);
      if (!app) return;
      app.status = "no_response";
      app.events = [...(app.events || []), { type: "no_response", label: "No response", date: new Date().toISOString().slice(0, 10) }];
      saveState();
      render();
    });
  });
  els.applicationList.querySelectorAll("[data-tailor]").forEach((link) => {
    link.addEventListener("click", () => {
      const app = state.applications.find((item) => item.id === link.dataset.tailor);
      if (!app) return;
      els.chatInput.value = `Tailor my resume and draft a concise cover letter for ${app.company} - ${app.role}. Use this job context: ${app.jobDescription || app.nextAction || app.sourceUrl || ""}`;
    });
  });
}

function applicationGroup(app) {
  if (["rejected", "declined", "withdrew", "accepted"].includes(app.status)) return "archived";
  if (["oa", "oa_completed", "round_1", "round_2", "round_3", "round_4", "round_5", "round_6", "offer"].includes(app.status)) return "next";
  return "active";
}

function deriveNextAction(status, notes = "") {
  if (status === "oa") return `Complete OA${extractDeadline(notes) ? ` by ${extractDeadline(notes)}` : ""}`;
  if (isRoundStatus(status)) return "Prepare interview notes and company-specific examples";
  if (status === "offer") return "Review offer details and decide accepted/declined";
  return "";
}

function extractDeadline(text) {
  const match = String(text || "").match(/(?:by|before|due|deadline)[:\s]+([A-Za-z]{3,9}\s+\d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i);
  return match ? match[1] : "";
}

async function renderLinks(app = state.applications[0]) {
  if (!app) {
    els.linkFinder.innerHTML = `<div class="linkCard">Select an application to generate company, JD, and portal navigation links.</div>`;
    return;
  }
  els.linkFinder.innerHTML = `<div class="linkCard">Finding links for ${escapeHtml(app.company)}...</div>`;
  try {
    const response = await fetch(`/api/search/company?company=${encodeURIComponent(app.company)}&role=${encodeURIComponent(app.role)}`);
    const data = await response.json();
    els.linkFinder.innerHTML = "";
    for (const link of data.links) {
      const item = document.createElement("div");
      item.className = "linkCard";
      item.innerHTML = `<strong>${escapeHtml(link.label)}</strong><p>${escapeHtml(app.role)}</p><a href="${escapeAttribute(link.url)}" target="_blank" rel="noreferrer">Open</a>`;
      els.linkFinder.append(item);
    }
  } catch (error) {
    els.linkFinder.innerHTML = `<div class="linkCard">Link search failed: ${escapeHtml(error.message)}</div>`;
  }
}

async function refreshRecommendations() {
  savePreferences();
  els.agentStatus.textContent = "Backend recommendation agent is searching sources, reading job descriptions, filtering, and drafting cover letters...";
  els.recommendationList.innerHTML = `<div class="recommendationCard">Agent running. This can take a minute for description reads.</div>`;
  try {
    const response = await fetch("/api/agent/recommendations/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(agentStatePayload())
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Agent run failed");
    state.recommendations = data.recommendations || [];
    saveState();
    renderRecommendations();
    notifyAgentAlerts(data.alerts || []);
    els.agentStatus.textContent = `Agent scanned ${data.scanned} jobs, kept ${data.kept} high-relevance matches, created ${data.alerted} alerts. Scheduled runs: 10:00 and 18:00.`;
  } catch (error) {
    els.agentStatus.textContent = `Recommendation agent failed: ${error.message}`;
    els.recommendationList.innerHTML = `<div class="recommendationCard">Recommendation agent failed: ${escapeHtml(error.message)}</div>`;
  }
}

function agentStatePayload() {
  return {
    applications: state.applications,
    recommendations: state.recommendations,
    resumeText: state.resumeText,
    pastGptLink: state.pastGptLink,
    chat: state.chat,
    preferences: state.preferences,
    profile: state.profile
  };
}

async function syncAgentState() {
  await fetch("/api/agent/state", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(agentStatePayload())
  }).catch(() => null);
}

async function enrichRecommendationDescriptions() {
  const top = state.recommendations.filter((item) => !item.error && item.applicationLink).slice(0, 8);
  await Promise.all(top.map(async (job) => {
    if (job.fullDescription) return;
    try {
      const response = await fetch(`/api/job-description?url=${encodeURIComponent(job.applicationLink)}`);
      const data = await response.json();
      if (response.ok && data.description) {
        job.fullDescription = data.description;
        const rescored = scoreJob({ ...job, description: `${job.description} ${data.description}` });
        job.score = Math.max(job.score, rescored.score);
        job.embedding = rescored.embedding;
      }
    } catch {
      job.fullDescription = "";
    }
  }));
  state.recommendations.sort((a, b) => (b.score || 0) - (a.score || 0));
}

function scoreJob(job) {
  const historyText = state.applications.map((app) => `${app.company} ${app.role} ${app.jobDescription || ""}`).join(" ");
  const resumeText = state.resumeText || "";
  const preferenceText = `${state.preferences.keywords} ${state.preferences.location} ${state.preferences.yoe}`;
  const jobText = `${job.company} ${job.role} ${job.location} ${job.description} ${(job.tags || []).join(" ")}`;
  if (isClearlyTooSenior(jobText)) return { ...job, score: 0, rejectedReason: "senior role" };
  if (state.preferences.yoe === "Intern/New grad" && !isEarlyCareer(jobText)) return { ...job, score: 0, rejectedReason: "not early career" };
  const score =
    keywordScore(jobText, historyText) * 0.45 +
    keywordScore(jobText, resumeText) * 0.3 +
    keywordScore(jobText, preferenceText) * 0.25 +
    recencyScore(job.datePosted) * 15 +
    earlyCareerBoost(jobText);
  return { ...job, score: Math.round(Math.min(100, score)), embedding: vectorize(jobText) };
}

function keywordScore(target, source) {
  const targetWords = importantWords(target);
  const sourceWords = importantWords(source);
  if (!targetWords.size || !sourceWords.size) return 0;
  let hits = 0;
  for (const word of sourceWords) {
    if (targetWords.has(word)) hits += 1;
  }
  return Math.min(100, (hits / Math.min(sourceWords.size, 24)) * 100);
}

function importantWords(text) {
  const stop = new Set(["the", "and", "for", "with", "from", "this", "that", "you", "your", "job", "role"]);
  return new Set(
    String(text || "")
      .toLowerCase()
      .match(/[a-z0-9+#.]{3,}/g)
      ?.filter((word) => !stop.has(word)) || []
  );
}

function recencyScore(dateText) {
  const lower = String(dateText || "").toLowerCase();
  if (lower.includes("today") || lower.includes("day")) return 1;
  if (lower.includes("week")) return 0.6;
  return 0.25;
}

function passesFilters(job) {
  if (job.rejectedReason || job.score < 25) return false;
  const location = state.preferences.location.toLowerCase();
  const keywords = state.preferences.keywords.toLowerCase();
  const maxAge = Number(state.preferences.datePosted || 9999);
  const haystack = `${job.company} ${job.role} ${job.location} ${job.description}`.toLowerCase();
  if (location && !haystack.includes(location) && !haystack.includes("remote")) return false;
  if (keywords && !keywords.split(/[, ]+/).filter(Boolean).some((term) => haystack.includes(term))) return false;
  if (ageInDays(job.datePosted) > maxAge) return false;
  if (state.preferences.yoe === "Intern/New grad" && (isClearlyTooSenior(haystack) || !isEarlyCareer(haystack))) return false;
  return true;
}

function isClearlyTooSenior(text) {
  return /\b(senior|sr\.|staff|principal|lead|manager|architect|director|5\+|6\+|7\+|8\+|10\+)\b/i.test(text);
}

function isEarlyCareer(text) {
  return /\b(new grad|new-grad|early career|entry level|entry-level|university grad|graduate|intern|internship|engineer 1|engineer i|junior|0-1|0-2|2026)\b/i.test(text);
}

function earlyCareerBoost(text) {
  return isEarlyCareer(text) ? 18 : 0;
}

function ageInDays(dateText) {
  const lower = String(dateText || "").toLowerCase().trim();
  const numeric = Number((lower.match(/\d+/) || ["0"])[0]);
  if (lower.includes("mo")) return numeric * 30;
  if (lower.includes("month")) return numeric * 30;
  if (lower.includes("week") || lower.includes("wk")) return numeric * 7;
  if (lower.includes("day") || lower.endsWith("d")) return numeric;
  if (lower.includes("today") || lower === "0") return 0;
  const parsed = Date.parse(dateText);
  if (Number.isFinite(parsed)) return Math.max(0, Math.floor((Date.now() - parsed) / 86400000));
  return 0;
}

function renderRecommendations() {
  const recs = state.recommendations || [];
  els.recommendationList.innerHTML = recs.length ? "" : `<div class="recommendationCard">Refresh jobs to generate alerts from your history.</div>`;
  for (const rec of recs) {
    const card = document.createElement("article");
    card.className = "recommendationCard";
    if (rec.error) {
      card.innerHTML = `<strong>Provider setup needed</strong><p>${escapeHtml(rec.error)}</p>`;
    } else {
      card.innerHTML = `
        <div class="cardTop">
          <div class="titleBlock"><strong>${escapeHtml(rec.company)}</strong><span>${escapeHtml(rec.role)}</span></div>
          <span class="pill">${rec.score}% fit</span>
        </div>
        <div class="cardMeta"><span>${escapeHtml(rec.location || "Location unknown")}</span><span>${escapeHtml(rec.datePosted || "")}</span><span>${escapeHtml(rec.source)}</span></div>
        <div class="scoreBar"><span style="width:${rec.score}%"></span></div>
        <div class="cardActions">
          ${rec.applicationLink ? `<a href="${escapeAttribute(rec.applicationLink)}" target="_blank" rel="noreferrer">Apply</a>` : ""}
          <a class="recommendedApply" href="${escapeAttribute(rec.applicationLink || `https://www.google.com/search?q=${encodeURIComponent(`${rec.company} ${rec.role} apply`)}`)}" target="_blank" rel="noreferrer">Recommended apply</a>
          <a href="#resume" data-rec-tailor="${escapeAttribute(rec.id)}">Tailor resume</a>
          <a href="https://www.google.com/search?q=${encodeURIComponent(`${rec.company} ${rec.role} job description qualifications`)}" target="_blank" rel="noreferrer">Find JD</a>
        </div>
        ${rec.keywordMatches?.length ? `<p class="jobSnippet">Matched: ${escapeHtml(rec.keywordMatches.slice(0, 8).join(", "))}</p>` : ""}
        ${rec.coverLetter ? `<details class="coverLetter"><summary>Tailored cover letter draft</summary>${escapeHtml(rec.coverLetter)}</details>` : ""}
      `;
    }
    els.recommendationList.append(card);
  }
  els.recommendationList.querySelectorAll("[data-rec-tailor]").forEach((link) => {
    link.addEventListener("click", () => {
      const rec = state.recommendations.find((item) => item.id === link.dataset.recTailor);
      if (!rec) return;
      els.chatInput.value = `Analyze fit and tailor my resume for ${rec.company} - ${rec.role}. Job description and qualifications: ${rec.description || ""}`;
    });
  });
}

function maybeAlert() {
  if (Notification.permission !== "granted") return;
  const top = (state.recommendations || []).find((rec) => !rec.error && rec.score >= 70);
  if (!top) return;
  new Notification("Strong job match found", {
    body: `${top.company} - ${top.role} (${top.score}% fit)`
  });
}

function notifyAgentAlerts(alerts) {
  if (Notification.permission !== "granted") return;
  for (const alert of alerts.slice(0, 3)) {
    new Notification("Highly relevant job found", {
      body: alert.body || alert.title
    });
  }
}

async function pollAgentAlerts() {
  try {
    const response = await fetch("/api/agent/alerts");
    const data = await response.json();
    if (data.recommendations?.length) {
      state.recommendations = data.recommendations;
      saveState();
      renderRecommendations();
    }
    const seen = new Set(state.seenAlertIds || []);
    const fresh = (data.alerts || []).filter((alert) => !seen.has(alert.id));
    if (fresh.length) {
      notifyAgentAlerts(fresh);
      state.seenAlertIds = [...seen, ...fresh.map((alert) => alert.id)].slice(-300);
      saveState();
    }
    if (data.lastRunAt && els.agentStatus) {
      els.agentStatus.textContent = `Backend agent runs at 10:00 and 18:00. Last run: ${new Date(data.lastRunAt).toLocaleString()}.`;
    }
  } catch {
    // Polling is best-effort; manual runs still work.
  }
}

function saveResume() {
  state.resumeText = els.resumeText.value;
  state.pastGptLink = els.pastGptLink.value.trim();
  saveState();
  syncAgentState();
  renderRecommendations();
}

async function readResumeFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (!/\.(txt|md)$/i.test(file.name)) {
    alert("For now, upload .txt or .md for accurate local parsing. Paste PDF/DOCX text into the box.");
    return;
  }
  els.resumeText.value = await file.text();
  saveResume();
}

async function sendChat(event) {
  event.preventDefault();
  const content = els.chatInput.value.trim();
  if (!content) return;
  state.chat.push({ role: "user", content, createdAt: new Date().toISOString() });
  els.chatInput.value = "";
  renderChat();
  saveState();

  const context = buildRagContext(content);
  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "user", content: context },
          ...state.chat.slice(-8).map(({ role, content }) => ({ role, content }))
        ]
      })
    });
    const data = await response.json();
    state.chat.push({ role: "assistant", content: data.answer || data.error || "No response.", createdAt: new Date().toISOString() });
  } catch (error) {
    state.chat.push({ role: "assistant", content: `Chat failed: ${error.message}`, createdAt: new Date().toISOString() });
  }
  saveState();
  renderChat();
}

function buildRagContext(prompt) {
  const relevantApps = state.applications
    .map((app) => `${app.company} - ${app.role} - ${statusLabels[app.status] || app.status} - ${app.date}. ${app.jobDescription || ""}`)
    .slice(0, 30)
    .join("\n");
  const relevantJobs = (state.recommendations || [])
    .filter((rec) => !rec.error)
    .slice(0, 10)
    .map((rec) => `${rec.company} - ${rec.role} - ${rec.location} - ${rec.score}% fit`)
    .join("\n");
  return `User request: ${prompt}

Resume context:
${state.resumeText.slice(0, 6000)}

Past GPT/context link:
${state.pastGptLink || "None"}

Application history:
${relevantApps}

Recommended jobs:
${relevantJobs}`;
}

function renderChat() {
  els.chatHistory.innerHTML = state.chat.length ? "" : `<div class="message assistant">Ask for resume edits, a role-specific cover letter, or why a posting matches your background.</div>`;
  for (const msg of state.chat) {
    const div = document.createElement("div");
    div.className = `message ${msg.role}`;
    div.textContent = msg.content;
    els.chatHistory.append(div);
  }
  els.chatHistory.scrollTop = els.chatHistory.scrollHeight;
}

function savePreferences() {
  state.preferences = {
    keywords: els.targetKeywords.value,
    location: els.targetLocation.value,
    country: els.targetCountry.value || "United States",
    yoe: els.targetYoe.value,
    datePosted: els.datePosted.value,
    customSources: els.customSources.value,
    gmailApiLookback: els.gmailApiLookback.value
  };
  saveState();
  syncAgentState();
}

async function refreshGmailStatus() {
  try {
    const response = await fetch("/api/gmail/status");
    const status = await response.json();
    if (status.connected && status.email && !state.profile?.email) {
      state.profile = { name: status.email.split("@")[0], email: status.email, provider: "google" };
      saveState();
      renderProfile();
    }
    if (!status.configured) {
      els.gmailStatus.textContent = `Gmail API not configured. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Redirect URI: ${status.redirectUri}`;
      return;
    }
    els.gmailStatus.textContent = status.connected ? `Connected: ${status.email || "Gmail account"}` : `Ready to connect. Redirect URI: ${status.redirectUri}`;
  } catch (error) {
    els.gmailStatus.textContent = `Gmail status failed: ${error.message}`;
  }
}

async function signInWithGoogle() {
  const response = await fetch("/api/gmail/status");
  const status = await response.json();
  if (status.connected) {
    state.profile = { name: (status.email || "Google user").split("@")[0], email: status.email || "", provider: "google" };
    saveState();
    renderProfile();
    if (Notification.permission === "default") await requestNotifications();
    return;
  }
  await connectGmail();
}

async function connectGmail() {
  const response = await fetch("/api/gmail/auth-url");
  const data = await response.json();
  if (!response.ok) {
    els.gmailStatus.textContent = data.error || "Could not create Gmail auth URL.";
    return;
  }
  window.open(data.url, "_blank", "noopener");
}

async function syncGmail() {
  savePreferences();
  els.gmailStatus.textContent = "Syncing Gmail application emails...";
  try {
    const response = await fetch(`/api/gmail/sync?months=${encodeURIComponent(els.gmailApiLookback.value)}&maxResults=200`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Gmail sync failed");
    mergeApplications(data.applications || []);
    saveState();
    render();
    els.gmailStatus.textContent = `Gmail synced: scanned ${data.scanned} messages, imported ${data.applications.length} application records.`;
  } catch (error) {
    els.gmailStatus.textContent = `Gmail sync failed: ${error.message}`;
  }
}

function mergeApplications(applications) {
  const byId = new Map(state.applications.map((app) => [app.id, app]));
  for (const incoming of applications.map(normalizeApplication)) {
    const existing = byId.get(incoming.id);
    if (!existing) {
      byId.set(incoming.id, incoming);
      continue;
    }
    const events = [...(existing.events || []), ...(incoming.events || [])];
    byId.set(incoming.id, {
      ...existing,
      ...incoming,
      dateApplied: existing.dateApplied || incoming.dateApplied,
      jobDescription: incoming.jobDescription || existing.jobDescription,
      sourceUrl: incoming.sourceUrl || existing.sourceUrl,
      applicationPortal: incoming.applicationPortal || existing.applicationPortal,
      events
    });
  }
    state.applications = [...byId.values()];
  syncAgentState();
}

function exportData() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "jobtracker-data.json";
  anchor.click();
  URL.revokeObjectURL(url);
}

async function importData(event) {
  const file = event.target.files[0];
  if (!file) return;
  const imported = JSON.parse(await file.text());
  Object.assign(state, normalizeState(imported));
  saveState();
  syncAgentState();
  render();
}

async function requestNotifications() {
  const permission = await Notification.requestPermission();
  alert(permission === "granted" ? "Alerts enabled for this browser." : "Alerts were not enabled.");
}

async function askForAlertsOnce() {
  if (state.alertPrompted || Notification.permission !== "default") return;
  state.alertPrompted = true;
  saveState();
  setTimeout(async () => {
    if (confirm("Allow popup alerts for highly relevant job recommendations and Gmail application updates?")) {
      await requestNotifications();
    }
  }, 700);
}

function clearData() {
  if (!confirm("Clear local JobTracker webapp data?")) return;
  localStorage.removeItem(storeKey);
  location.reload();
}

function loadState() {
  const saved = localStorage.getItem(storeKey);
  return normalizeState(saved ? JSON.parse(saved) : {});
}

function normalizeState(value) {
  return {
    applications: Array.isArray(value.applications) ? value.applications.map(normalizeApplication) : seedApplications(),
    recommendations: Array.isArray(value.recommendations) ? value.recommendations : [],
    resumeText: value.resumeText || "",
    pastGptLink: value.pastGptLink || "",
    profile: value.profile || null,
    alertPrompted: Boolean(value.alertPrompted),
    seenAlertIds: Array.isArray(value.seenAlertIds) ? value.seenAlertIds : [],
    chat: Array.isArray(value.chat) ? value.chat : [],
    applicationTab: value.applicationTab || "active",
    preferences: {
      keywords: "software engineer, AI, intern, new grad",
      location: "Remote",
      country: "United States",
      yoe: "Intern/New grad",
      datePosted: "7",
      customSources: "",
      gmailApiLookback: "6",
      ...(value.preferences || {})
    }
  };
}

function normalizeApplication(app) {
  const mappedStatus = mapIncomingStatus(app.status || app.statusLabel);
  const eventDates = (app.events || []).map((event) => event.date).filter(Boolean);
  const firstEventDate = eventDates.sort()[0] || app.dateApplied || app.date || app.lastSeenAt || new Date().toISOString();
  return {
    id: app.id || stableId(`${app.company}|${app.role}`),
    company: app.company || "Unknown company",
    role: app.role || "Unknown role",
    status: mappedStatus,
    date: String(app.lastSeenAt || app.date || firstEventDate).slice(0, 10),
    dateApplied: String(app.dateApplied || firstEventDate).slice(0, 10),
    sourceUrl: app.sourceUrl || app.applicationPortal || "",
    applicationPortal: app.applicationPortal || app.sourceUrl || "",
    jobDescription: app.jobDescription || app.description || "",
    nextAction: app.nextAction || deriveNextAction(mappedStatus, app.jobDescription || ""),
    events: Array.isArray(app.events) ? app.events : []
  };
}

function mapIncomingStatus(status) {
  const lower = String(status || "").toLowerCase();
  if (lower.includes("oa") || lower.includes("assessment")) return "oa";
  if (lower.includes("reject")) return "rejected";
  if (lower.includes("offer")) return "offer";
  if (lower.includes("interview") || lower.includes("round")) return "round_1";
  if (lower.includes("complete")) return "oa_completed";
  return lower.replace(/\s+/g, "_") || "applied";
}

function importExtensionPayloadFromHash() {
  const prefix = "#extensionImport=";
  if (!location.hash.startsWith(prefix)) return;
  try {
    const json = decodeURIComponent(escape(atob(location.hash.slice(prefix.length))));
    const imported = JSON.parse(json).map(normalizeApplication);
    const byId = new Map(state.applications.map((app) => [app.id, app]));
    for (const app of imported) byId.set(app.id, { ...(byId.get(app.id) || {}), ...app });
    state.applications = [...byId.values()];
    history.replaceState(null, "", location.pathname);
    saveState();
  } catch (error) {
    console.warn("Extension import failed", error);
  }
}

function vectorize(text) {
  const words = [...importantWords(text)];
  const vector = {};
  for (const word of words) vector[word] = (vector[word] || 0) + 1;
  return vector;
}

function seedApplications() {
  const today = new Date();
  return [
    sampleApp("Acme AI", "Agentic AI - Software Development Intern", "applied", -18),
    sampleApp("Northstar Labs", "Software Engineering Intern", "oa", -12),
    sampleApp("Helio Systems", "Backend Engineer Intern", "round_1", -9),
    sampleApp("Atlas Compute", "AI Platform Intern", "round_2", -8),
    sampleApp("SignalWorks", "Software Engineer New Grad", "round_3", -7),
    sampleApp("BrightLayer", "Full Stack Intern", "offer", -5),
    sampleApp("Vertex Labs", "ML Infrastructure Intern", "accepted", -2),
    sampleApp("Cedar Analytics", "Data Engineer Intern", "withdrew", -4),
    sampleApp("Nimbus Robotics", "Robotics Software Intern", "declined", -3),
    sampleApp("Metro Cloud", "New Grad Software Engineer", "no_response", -22),
    sampleApp("Quartz Robotics", "ML Software Intern", "rejected", -28),
    sampleApp("Riverbank", "Backend Software Intern", "no_response", -16),
    sampleApp("CoreSearch", "Search Engineer Intern", "rejected", -15)
  ];

  function sampleApp(company, role, status, offset) {
    const date = new Date(today);
    date.setDate(today.getDate() + offset);
    return {
      id: stableId(`${company}|${role}`),
      company,
      role,
      status,
      date: date.toISOString().slice(0, 10),
      sourceUrl: "",
      events: [{ type: status, label: statusLabels[status], date: date.toISOString().slice(0, 10) }]
    };
  }
}

function saveState() {
  localStorage.setItem(storeKey, JSON.stringify(state));
}

function formatDate(value) {
  if (!value) return "No date";
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${value}T00:00:00`));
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

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function stableId(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return `item_${Math.abs(hash)}`;
}
