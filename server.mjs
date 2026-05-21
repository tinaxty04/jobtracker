import { createServer } from "node:http";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const webRoot = join(root, "webapp");
const dataRoot = join(root, "data");
const gmailTokenPath = join(dataRoot, "gmail-tokens.json");
const agentStatePath = join(dataRoot, "agent-state.json");
const port = Number(process.env.PORT || 4173);

const simplifyReadme =
  "https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/README.md";

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(url, res);
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
});

server.listen(port, () => {
  console.log(`JobTracker webapp running at http://localhost:${port}`);
  scheduleBackendAgents();
});

async function handleApi(req, res, url) {
  if (url.pathname === "/api/agent/state" && req.method === "POST") {
    const body = await readJson(req);
    await saveAgentState(mergeAgentState(await readAgentState(), body));
    sendJson(res, 200, { ok: true });
    return;
  }

  if (url.pathname === "/api/agent/alerts") {
    const state = await readAgentState();
    sendJson(res, 200, { alerts: state.alerts || [], recommendations: state.recommendations || [], lastRunAt: state.lastRecommendationRunAt || "" });
    return;
  }

  if (url.pathname === "/api/agent/gmail/run") {
    sendJson(res, 200, await runGmailAgent());
    return;
  }

  if (url.pathname === "/api/agent/recommendations/run") {
    if (req.method === "POST") {
      const body = await readJson(req);
      await saveAgentState(mergeAgentState(await readAgentState(), body));
    }
    sendJson(res, 200, await runRecommendationAgent({ reason: "manual" }));
    return;
  }

  if (url.pathname === "/api/gmail/status") {
    sendJson(res, 200, await gmailStatus());
    return;
  }

  if (url.pathname === "/api/gmail/auth-url") {
    sendJson(res, 200, { url: gmailAuthUrl() });
    return;
  }

  if (url.pathname === "/api/gmail/oauth/callback") {
    await handleGmailCallback(res, url);
    return;
  }

  if (url.pathname === "/api/gmail/sync") {
    const months = Number(url.searchParams.get("months") || 6);
    const maxResults = Number(url.searchParams.get("maxResults") || 100);
    sendJson(res, 200, await syncGmailApplications({ months, maxResults }));
    return;
  }

  if (url.pathname === "/api/recommendations/simplify") {
    const markdown = await fetchText(simplifyReadme);
    const jobs = parseSimplifyJobs(markdown);
    sendJson(res, 200, { source: "SimplifyJobs/New-Grad-Positions", updatedAt: new Date().toISOString(), jobs });
    return;
  }

  if (url.pathname === "/api/recommendations/source") {
    const sourceUrl = url.searchParams.get("url") || "";
    if (!sourceUrl.startsWith("https://")) {
      sendJson(res, 400, { error: "Only https:// source URLs are supported." });
      return;
    }
    const fetchUrl = normalizeSourceUrl(sourceUrl);
    const markdown = await fetchText(fetchUrl);
    const jobs = parseSimplifyJobs(markdown).map((job) => ({ ...job, source: hostLabel(sourceUrl) }));
    sendJson(res, 200, { source: sourceUrl, updatedAt: new Date().toISOString(), jobs });
    return;
  }

  if (url.pathname === "/api/search/company") {
    const company = url.searchParams.get("company") || "";
    const role = url.searchParams.get("role") || "";
    sendJson(res, 200, buildNavigationLinks(company, role));
    return;
  }

  if (url.pathname === "/api/job-description") {
    const jobUrl = url.searchParams.get("url") || "";
    if (!jobUrl.startsWith("https://")) {
      sendJson(res, 400, { error: "Only https:// job URLs are supported." });
      return;
    }
    const html = await fetchText(jobUrl);
    sendJson(res, 200, { url: jobUrl, description: extractReadableJobText(html) });
    return;
  }

  if (url.pathname === "/api/chat" && req.method === "POST") {
    const body = await readJson(req);
    const response = await callOpenAI(body);
    sendJson(res, 200, response);
    return;
  }

  sendJson(res, 404, { error: "Unknown API route" });
}

async function serveStatic(url, res) {
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = normalize(decodeURIComponent(requested)).replace(/^(\.\.[/\\])+/, "");
  const filePath = join(webRoot, safePath);
  if (!filePath.startsWith(webRoot)) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }
  const fileStat = await stat(filePath).catch(() => null);
  if (!fileStat || !fileStat.isFile()) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  res.writeHead(200, { "Content-Type": mimeTypes[extname(filePath)] || "application/octet-stream" });
  createReadStream(filePath).pipe(res);
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "jobtracker-local-webapp"
    }
  });
  if (!response.ok) throw new Error(`Fetch failed: ${response.status} ${response.statusText}`);
  return response.text();
}

function parseSimplifyJobs(markdown) {
  if (markdown.includes("<table")) return parseSimplifyHtmlTables(markdown);

  const lines = markdown.split("\n");
  const rows = [];
  for (const line of lines) {
    if (!line.startsWith("|") || line.includes("---")) continue;
    const cells = splitMarkdownRow(line);
    if (cells.length < 4) continue;
    const joined = cells.join(" ").toLowerCase();
    if (joined.includes("company") && joined.includes("role")) continue;

    const company = stripMarkdown(cells[0]);
    const role = stripMarkdown(cells[1]);
    const location = stripMarkdown(cells[2]);
    const applicationLink = firstMarkdownUrl(cells.join(" ")) || "";
    const datePosted = stripMarkdown(cells[cells.length - 1]);

    if (!company || !role || role.length < 3) continue;
    rows.push({
      id: stableId(`${company}|${role}|${location}|${applicationLink}`),
      source: "SimplifyJobs",
      company,
      role,
      location,
      datePosted,
      applicationLink,
      description: `${role} at ${company}. Location: ${location}. Posted: ${datePosted}.`,
      tags: inferTags(`${role} ${location}`),
      raw: cells.join(" | ")
    });
  }
  return rows.slice(0, 350);
}

function normalizeSourceUrl(url) {
  const parsed = new URL(url);
  if (parsed.host === "github.com" && parsed.pathname.includes("/blob/")) {
    const [, owner, repo, , branch, ...path] = parsed.pathname.split("/");
    return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path.join("/")}`;
  }
  return url;
}

function hostLabel(url) {
  return new URL(url).host.replace(/^www\./, "");
}

function parseSimplifyHtmlTables(markdown) {
  const jobs = [];
  const rowMatches = markdown.matchAll(/<tr>\s*([\s\S]*?)\s*<\/tr>/gi);
  let currentCompany = "";
  for (const rowMatch of rowMatches) {
    const cells = [...rowMatch[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => match[1]);
    if (cells.length < 5) continue;

    const rawCompany = stripMarkdown(stripHtml(cells[0]));
    const company = rawCompany && rawCompany !== "↳" ? rawCompany.replace(/^🔥\s*/, "") : currentCompany;
    if (company) currentCompany = company;

    const role = stripMarkdown(stripHtml(cells[1]));
    const location = stripMarkdown(stripHtml(cells[2]));
    const applicationLink = firstHref(cells[3], (href) => !href.includes("simplify.jobs/p/")) || firstHref(cells[3]);
    const datePosted = stripMarkdown(stripHtml(cells[4]));

    if (!company || !role || cells[3].includes("🔒")) continue;
    jobs.push({
      id: stableId(`${company}|${role}|${location}|${applicationLink}`),
      source: "SimplifyJobs",
      company,
      role,
      location,
      datePosted,
      applicationLink,
      description: `${role} at ${company}. Location: ${location}. Posted: ${datePosted}.`,
      tags: inferTags(`${role} ${location}`),
      raw: cells.map(stripHtml).join(" | ")
    });
  }
  return jobs.slice(0, 350);
}

function splitMarkdownRow(line) {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells = [];
  let current = "";
  let depth = 0;
  for (const char of trimmed) {
    if (char === "[") depth += 1;
    if (char === "]") depth = Math.max(0, depth - 1);
    if (char === "|" && depth === 0) {
      cells.push(current.trim());
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current.trim());
  return cells;
}

function stripMarkdown(value) {
  return String(value || "")
    .replace(/!\[[^\]]*]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/[*_`]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function firstMarkdownUrl(value) {
  const match = String(value || "").match(/\]\((https?:\/\/[^)]+)\)/);
  return match ? match[1] : "";
}

function firstHref(value, predicate = () => true) {
  const matches = String(value || "").matchAll(/href="([^"]+)"/gi);
  for (const match of matches) {
    if (predicate(match[1])) return match[1].replace(/&amp;/g, "&");
  }
  return "";
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/<\/(p|div|summary|details)>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function extractReadableJobText(html) {
  return stripHtml(String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<nav[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer[\s\S]*?<\/footer>/gi, " "))
    .replace(/\s+/g, " ")
    .slice(0, 7000);
}

function inferTags(text) {
  const lower = text.toLowerCase();
  const tags = [];
  for (const [tag, terms] of Object.entries({
    frontend: ["frontend", "front-end", "react", "ui"],
    backend: ["backend", "back-end", "platform", "api"],
    ai: ["ai", "ml", "machine learning", "llm", "agentic"],
    intern: ["intern", "internship"],
    newgrad: ["new grad", "new-grad", "university graduate"],
    remote: ["remote"]
  })) {
    if (terms.some((term) => lower.includes(term))) tags.push(tag);
  }
  return tags;
}

function buildNavigationLinks(company, role) {
  const cleanCompany = company.trim();
  const cleanRole = role.trim();
  const query = encodeURIComponent(`${cleanCompany} ${cleanRole}`.trim());
  const companyQuery = encodeURIComponent(cleanCompany);
  return {
    company: cleanCompany,
    role: cleanRole,
    links: [
      { label: "Search company + role", url: `https://www.google.com/search?q=${query}` },
      { label: "Company careers search", url: `https://www.google.com/search?q=${companyQuery}+careers+${encodeURIComponent(cleanRole)}` },
      { label: "LinkedIn jobs search", url: `https://www.linkedin.com/jobs/search/?keywords=${query}` },
      { label: "Glassdoor jobs search", url: `https://www.glassdoor.com/Job/jobs.htm?sc.keyword=${query}` },
      { label: "ZipRecruiter jobs search", url: `https://www.ziprecruiter.com/jobs-search?search=${query}` },
      { label: "Handshake search", url: `https://app.joinhandshake.com/stu/postings?query=${query}` }
    ]
  };
}

async function runGmailAgent() {
  const state = await readAgentState();
  const months = Number(state.preferences?.gmailApiLookback || 6);
  const status = await gmailStatus();
  if (!status.connected) {
    return { ok: false, skipped: true, reason: "Gmail is not connected." };
  }
  const result = await syncGmailApplications({ months, maxResults: 300 });
  const merged = mergeAgentState(state, { applications: result.applications });
  merged.lastGmailRunAt = new Date().toISOString();
  await saveAgentState(merged);
  return { ok: true, ...result };
}

async function runRecommendationAgent({ reason = "scheduled" } = {}) {
  const state = await readAgentState();
  const preferences = normalizeAgentPreferences(state.preferences || {});
  const candidates = await collectJobCandidates(preferences);
  const enriched = await Promise.all(candidates.slice(0, 120).map((job) => enrichCandidate(job)));
  const scored = await Promise.all(enriched.map((job) => scoreCandidate(job, state, preferences)));
  const recommendations = scored
    .filter((job) => job.keep)
    .sort((a, b) => b.score - a.score)
    .slice(0, 25);

  const withLetters = await Promise.all(recommendations.slice(0, 8).map((job) => attachCoverLetter(job, state, preferences)));
  const finalRecommendations = [
    ...withLetters,
    ...recommendations.slice(withLetters.length)
  ];
  const alerts = finalRecommendations
    .filter((job) => job.score >= 72)
    .map((job) => ({
      id: stableId(`alert|${job.id}|${new Date().toISOString().slice(0, 10)}`),
      type: "job_recommendation",
      title: `${job.company} - ${job.role}`,
      body: `${job.score}% fit. ${job.keywordMatches.slice(0, 5).join(", ")}`,
      url: job.applicationLink || "",
      score: job.score,
      createdAt: new Date().toISOString(),
      read: false
    }));

  const nextState = {
    ...state,
    recommendations: finalRecommendations,
    alerts: dedupeAlerts([...(state.alerts || []), ...alerts]).slice(-100),
    lastRecommendationRunAt: new Date().toISOString(),
    lastRecommendationReason: reason
  };
  await saveAgentState(nextState);
  return {
    ok: true,
    reason,
    scanned: candidates.length,
    kept: finalRecommendations.length,
    alerted: alerts.length,
    recommendations: finalRecommendations,
    alerts,
    nextRuns: ["10:00", "18:00"]
  };
}

async function collectJobCandidates(preferences) {
  const candidates = [];
  try {
    candidates.push(...parseSimplifyJobs(await fetchText(simplifyReadme)));
  } catch (error) {
    candidates.push({ error: `SimplifyJobs fetch failed: ${error.message}` });
  }
  for (const sourceUrl of String(preferences.customSources || "").split(/\n+/).map((line) => line.trim()).filter(Boolean)) {
    try {
      const markdown = await fetchText(normalizeSourceUrl(sourceUrl));
      candidates.push(...parseSimplifyJobs(markdown).map((job) => ({ ...job, source: hostLabel(sourceUrl) })));
    } catch (error) {
      candidates.push({ error: `${sourceUrl} fetch failed: ${error.message}` });
    }
  }
  return dedupeJobs(candidates.filter((job) => !job.error));
}

async function enrichCandidate(job) {
  if (!job.applicationLink) return job;
  try {
    const html = await fetchText(job.applicationLink);
    const fullDescription = extractReadableJobText(html);
    return { ...job, fullDescription, description: `${job.description || ""} ${fullDescription}`.trim() };
  } catch {
    return job;
  }
}

async function scoreCandidate(job, state, preferences) {
  const text = `${job.company} ${job.role} ${job.location} ${job.description || ""} ${job.fullDescription || ""}`;
  const lower = text.toLowerCase();
  const keywordSource = [
    preferences.keywords,
    state.resumeText,
    (state.applications || []).map((app) => `${app.company} ${app.role} ${app.jobDescription || ""}`).join(" "),
    (state.chat || []).map((msg) => msg.content).join(" ")
  ].join(" ");
  const keywordMatches = matchingKeywords(text, keywordSource);
  const rejectReasons = [];
  if (isSeniorRole(lower)) rejectReasons.push("senior/staff/manager role");
  if (preferences.yoe === "Intern/New grad" && !isEarlyCareerRole(lower)) rejectReasons.push("not new-grad/early-career");
  if (!locationInScope(job.location || text, preferences)) rejectReasons.push("outside location scope");
  if (ageInDaysServer(job.datePosted) > Number(preferences.datePosted || 9999)) rejectReasons.push("outside date window");

  const score =
    keywordMatches.length * 8 +
    (isEarlyCareerRole(lower) ? 28 : 0) +
    (locationInScope(job.location || text, preferences) ? 18 : 0) +
    Math.max(0, 14 - ageInDaysServer(job.datePosted)) +
    (/(software|swe|developer|engineer|backend|frontend|fullstack|ai|ml|platform)/i.test(text) ? 12 : 0);

  return {
    ...job,
    score: Math.min(100, Math.round(score)),
    keywordMatches,
    rejectReasons,
    keep: rejectReasons.length === 0 && score >= 72
  };
}

async function attachCoverLetter(job, state, preferences) {
  const context = {
    resume: String(state.resumeText || "").slice(0, 4500),
    applications: (state.applications || []).slice(0, 40).map((app) => `${app.company} - ${app.role}`).join("; "),
    chat: (state.chat || []).slice(-10).map((msg) => `${msg.role}: ${msg.content}`).join("\n"),
    preferences
  };
  const prompt = `Write a concise, specific, high-energy cover letter for this job. Avoid cliches, generic passion claims, and invented experience. Make it sound involved and relevant by tying the candidate's background to the company's role and qualifications.

Company: ${job.company}
Role: ${job.role}
Location: ${job.location}
Job description: ${(job.fullDescription || job.description || "").slice(0, 5000)}
Keyword matches: ${(job.keywordMatches || []).join(", ")}
Resume: ${context.resume}
Application history: ${context.applications}
Recent chat context: ${context.chat}`;

  if (!process.env.OPENAI_API_KEY) {
    return { ...job, coverLetter: fallbackCoverLetter(job, context), coverLetterModel: "local-template" };
  }
  try {
    const response = await callOpenAI({ messages: [{ role: "user", content: prompt }] });
    return { ...job, coverLetter: response.answer, coverLetterModel: process.env.OPENAI_MODEL || "gpt-4o-mini" };
  } catch {
    return { ...job, coverLetter: fallbackCoverLetter(job, context), coverLetterModel: "local-template" };
  }
}

function fallbackCoverLetter(job, context) {
  const matches = (job.keywordMatches || []).slice(0, 4).join(", ") || "software engineering";
  return `Dear ${job.company} team,

I am applying for the ${job.role} role because it closely matches the work I have been pursuing across my recent applications: ${matches}. What stands out to me is the chance to contribute as an early-career engineer in a role where I can learn quickly while still being useful from day one.

My background and application history point toward hands-on software engineering roles, especially where clear execution, product awareness, and technical curiosity matter. I would bring that same focus to ${job.company}: understanding the team’s priorities, ramping on the codebase, and turning ambiguous requirements into reliable shipped work.

I would be excited to discuss how my experience maps to this role and where I could contribute most immediately.

Best,
Tianyi`;
}

function normalizeAgentPreferences(preferences) {
  return {
    keywords: preferences.keywords || "software engineer, SWE, new grad, early career",
    location: preferences.location || "",
    country: preferences.country || "United States",
    yoe: preferences.yoe || "Intern/New grad",
    datePosted: preferences.datePosted || "7",
    customSources: preferences.customSources || "",
    gmailApiLookback: preferences.gmailApiLookback || "6"
  };
}

function locationInScope(locationText, preferences) {
  const text = String(locationText || "").toLowerCase();
  const country = String(preferences.country || "").toLowerCase();
  const location = String(preferences.location || "").toLowerCase();
  if (text.includes("remote")) return true;
  if (country && !countryAliases(country).some((alias) => text.includes(alias))) return false;
  if (location && !location.split(/[,/]+/).map((item) => item.trim()).filter(Boolean).some((item) => text.includes(item))) return false;
  return true;
}

function countryAliases(country) {
  if (/^(us|usa|u\.s\.|united states|america)$/.test(country)) return ["usa", "united states", " u.s.", " us", "nyc", "sf", "ca", "wa", "ma", "tx", "il"];
  if (/canada|ca/.test(country)) return ["canada", "toronto", "vancouver", "ontario", "bc"];
  return [country];
}

function isSeniorRole(text) {
  return /\b(senior|sr\.|staff|principal|lead|manager|architect|director|5\+|6\+|7\+|8\+|10\+)\b/i.test(text);
}

function isEarlyCareerRole(text) {
  return /\b(new grad|new-grad|early career|entry level|entry-level|university grad|graduate|intern|internship|engineer 1|engineer i|junior|0-1|0-2|2026)\b/i.test(text);
}

function matchingKeywords(target, source) {
  const targetWords = importantWordsServer(target);
  const sourceWords = importantWordsServer(source);
  return [...sourceWords].filter((word) => targetWords.has(word)).slice(0, 18);
}

function importantWordsServer(text) {
  const stop = new Set(["the", "and", "for", "with", "from", "this", "that", "your", "job", "role", "will", "are"]);
  return new Set(String(text || "").toLowerCase().match(/[a-z0-9+#.]{3,}/g)?.filter((word) => !stop.has(word)) || []);
}

function ageInDaysServer(dateText) {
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

function dedupeJobs(jobs) {
  return [...new Map(jobs.map((job) => [job.id || stableId(`${job.company}|${job.role}|${job.location}`), job])).values()];
}

function dedupeAlerts(alerts) {
  return [...new Map(alerts.map((alert) => [alert.id, alert])).values()];
}

async function readAgentState() {
  try {
    return JSON.parse(await readFile(agentStatePath, "utf8"));
  } catch {
    return { applications: [], recommendations: [], alerts: [], resumeText: "", chat: [], preferences: normalizeAgentPreferences({}) };
  }
}

async function saveAgentState(state) {
  await mkdir(dataRoot, { recursive: true });
  await writeFile(agentStatePath, JSON.stringify(state, null, 2));
}

function mergeAgentState(existing, incoming) {
  const mergedApps = dedupeApplications([...(existing.applications || []), ...(incoming.applications || [])]);
  return {
    ...existing,
    ...incoming,
    applications: mergedApps,
    preferences: normalizeAgentPreferences({ ...(existing.preferences || {}), ...(incoming.preferences || {}) }),
    recommendations: incoming.recommendations || existing.recommendations || [],
    alerts: incoming.alerts || existing.alerts || []
  };
}

function scheduleBackendAgents() {
  const runIfDue = async () => {
    const now = new Date();
    const hour = now.getHours();
    const minute = now.getMinutes();
    if (![10, 18].includes(hour) || minute > 5) return;
    const state = await readAgentState();
    const marker = `${now.toISOString().slice(0, 10)}T${String(hour).padStart(2, "0")}`;
    if (state.lastScheduledMarker === marker) return;
    state.lastScheduledMarker = marker;
    await saveAgentState(state);
    await runGmailAgent().catch(() => null);
    await runRecommendationAgent({ reason: "scheduled" }).catch(() => null);
  };
  setInterval(runIfDue, 5 * 60 * 1000);
  runIfDue().catch(() => null);
}

async function gmailStatus() {
  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const tokens = await readGmailTokens();
  return {
    configured,
    connected: Boolean(tokens?.refresh_token || tokens?.access_token),
    email: tokens?.email || "",
    redirectUri: gmailRedirectUri()
  };
}

function gmailRedirectUri() {
  return process.env.GOOGLE_REDIRECT_URI || `http://localhost:${port}/api/gmail/oauth/callback`;
}

function gmailAuthUrl() {
  if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) {
    throw new Error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET before connecting Gmail.");
  }
  const params = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID,
    redirect_uri: gmailRedirectUri(),
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: "openid email profile https://www.googleapis.com/auth/gmail.readonly"
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

async function handleGmailCallback(res, url) {
  const code = url.searchParams.get("code");
  if (!code) {
    sendHtml(res, 400, "<h1>Missing Gmail authorization code</h1>");
    return;
  }
  const tokens = await exchangeGmailCode(code);
  const profile = await gmailFetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", tokens);
  await saveGmailTokens({ ...tokens, email: profile.emailAddress });
  sendHtml(res, 200, "<h1>Gmail connected</h1><p>You can close this tab and return to JobTracker.</p>");
}

async function exchangeGmailCode(code) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      redirect_uri: gmailRedirectUri(),
      grant_type: "authorization_code"
    })
  });
  if (!response.ok) throw new Error(`Gmail token exchange failed: ${response.status} ${await response.text()}`);
  const data = await response.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    scope: data.scope,
    token_type: data.token_type,
    expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000
  };
}

async function syncGmailApplications({ months = 6, maxResults = 100 } = {}) {
  let tokens = await ensureGmailAccessToken();
  const query = [
    `newer_than:${Math.max(1, Math.min(24, months))}m`,
    "(application OR applied OR assessment OR interview OR rejection OR unfortunately OR offer)",
    "(intern OR internship OR \"new grad\" OR \"early career\" OR engineer OR developer)"
  ].join(" ");
  const listUrl = new URL("https://gmail.googleapis.com/gmail/v1/users/me/messages");
  listUrl.searchParams.set("q", query);
  listUrl.searchParams.set("maxResults", String(Math.max(10, Math.min(500, maxResults))));

  const listed = await gmailFetch(listUrl.toString(), tokens);
  const messages = listed.messages || [];
  const applications = [];
  for (const message of messages) {
    tokens = await ensureGmailAccessToken();
    const raw = await gmailFetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${message.id}?format=full`, tokens);
    const app = parseGmailMessage(raw);
    if (app) applications.push(app);
  }
  return {
    query,
    scanned: messages.length,
    applications: dedupeApplications(applications),
    syncedAt: new Date().toISOString()
  };
}

function parseGmailMessage(message) {
  const headers = Object.fromEntries((message.payload?.headers || []).map((header) => [header.name.toLowerCase(), header.value]));
  const subject = headers.subject || "";
  const from = headers.from || "";
  const date = headers.date ? new Date(headers.date).toISOString() : new Date(Number(message.internalDate || Date.now())).toISOString();
  const text = normalizeText(`${subject} ${from} ${decodeGmailPayload(message.payload) || message.snippet || ""}`);
  const status = detectApplicationStatus(text);
  if (!status) return null;
  const role = deriveEmailRole(text, subject);
  const company = deriveEmailCompany(text, from);
  const sourceUrl = `https://mail.google.com/mail/u/0/#all/${message.id}`;
  return {
    id: stableId(`${company}|${role}`),
    company,
    role,
    status: status.id,
    statusLabel: status.label,
    date: date.slice(0, 10),
    dateApplied: status.id === "applied" ? date.slice(0, 10) : "",
    sourceUrl,
    applicationPortal: firstUrl(text),
    jobDescription: extractEmailJobDescription(text),
    nextAction: status.id === "oa" ? `Complete OA${extractDeadline(text) ? ` by ${extractDeadline(text)}` : ""}` : "",
    events: [{
      type: status.id,
      label: status.label,
      date,
      sourceUrl,
      sourceTitle: subject,
      matchedPattern: status.pattern
    }]
  };
}

function detectApplicationStatus(text) {
  const patterns = [
    ["rejected", "Rejected", ["not moving forward", "will not be moving forward", "decided to pursue other candidates", "not selected", "unfortunately"]],
    ["offer", "Offer", ["offer letter", "pleased to offer", "extend an offer", "congratulations"]],
    ["oa", "OA invitation", ["online assessment", "coding assessment", "technical assessment", "hackerrank", "codesignal", "assessment invitation"]],
    ["oa_completed", "OA completed", ["assessment completed", "submitted your assessment", "completed the assessment"]],
    ["round_1", "1st round", ["schedule an interview", "interview invitation", "phone screen", "technical interview", "meet with the team"]],
    ["applied", "Applied", ["received your application", "application has been received", "thank you for applying", "thanks for applying", "application submitted", "your application for"]]
  ];
  const lower = text.toLowerCase();
  for (const [id, label, terms] of patterns) {
    const pattern = terms.find((term) => lower.includes(term));
    if (pattern) return { id, label, pattern };
  }
  return null;
}

function deriveEmailRole(text, subject) {
  const role = firstCapture(text, [
    /(?:application for|applied for|for the)\s+(.{3,110}?)(?:\s+(?:role|position|job|opening|internship)|[.!?\n])/i,
    /(?:role|position|job):\s*(.{3,110}?)(?:[\n.!?]|$)/i,
    /(.{3,110}?(?:Intern|Engineer|Developer|Scientist|Analyst|Designer|Associate|New Grad))(?:\s+(?:role|position|job)|[.!?\n])/i
  ]);
  return cleanEmailValue(role || subject.replace(/^(re:|fwd:)\s*/i, "")) || "Unknown role";
}

function deriveEmailCompany(text, from) {
  const company = firstCapture(text, [
    /(?:thank you for applying to|thanks for applying to)\s+([A-Z][A-Za-z0-9&.,' -]{1,64})/i,
    /\b(?:from|with)\s+([A-Z][A-Za-z0-9&.,' -]{1,64})(?:\s+(?:team|recruiting|talent|careers))?/i
  ]);
  if (company && !/your application|our team|talent acquisition/i.test(company)) return cleanEmailValue(company);
  const emailDomain = from.match(/@([A-Za-z0-9.-]+)/)?.[1] || "";
  return emailDomain
    .replace(/^mail\.|^jobs\.|^careers\./, "")
    .split(".")
    .slice(0, -1)
    .join(" ")
    .replace(/[-_]/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase()) || "Unknown company";
}

function extractEmailJobDescription(text) {
  return firstCapture(text, [
    /(?:job description|about the role|responsibilities|qualifications)[:\s]+(.{80,1400})/i
  ]) || "";
}

function extractDeadline(text) {
  return firstCapture(text, [
    /(?:by|before|due|deadline)[:\s]+([A-Za-z]{3,9}\s+\d{1,2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i
  ]);
}

function decodeGmailPayload(payload) {
  if (!payload) return "";
  const parts = payload.parts || [];
  if (payload.body?.data) return decodeBase64Url(payload.body.data);
  return parts.map((part) => decodeGmailPayload(part)).filter(Boolean).join("\n");
}

function decodeBase64Url(value) {
  return Buffer.from(String(value).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

async function gmailFetch(url, tokens) {
  const response = await fetch(url, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  if (response.status === 401) {
    await refreshGmailAccessToken(tokens);
    return gmailFetch(url, await readGmailTokens());
  }
  if (!response.ok) throw new Error(`Gmail API failed: ${response.status} ${await response.text()}`);
  return response.json();
}

async function ensureGmailAccessToken() {
  const tokens = await readGmailTokens();
  if (!tokens) throw new Error("Gmail is not connected. Connect Gmail first.");
  if (tokens.access_token && tokens.expiry_date && tokens.expiry_date > Date.now() + 60000) return tokens;
  return refreshGmailAccessToken(tokens);
}

async function refreshGmailAccessToken(tokens) {
  if (!tokens?.refresh_token) throw new Error("Missing Gmail refresh token. Reconnect Gmail.");
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      refresh_token: tokens.refresh_token,
      grant_type: "refresh_token"
    })
  });
  if (!response.ok) throw new Error(`Gmail token refresh failed: ${response.status} ${await response.text()}`);
  const data = await response.json();
  const nextTokens = {
    ...tokens,
    access_token: data.access_token,
    expiry_date: Date.now() + Number(data.expires_in || 3600) * 1000
  };
  await saveGmailTokens(nextTokens);
  return nextTokens;
}

async function readGmailTokens() {
  try {
    return JSON.parse(await readFile(gmailTokenPath, "utf8"));
  } catch {
    return null;
  }
}

async function saveGmailTokens(tokens) {
  await mkdir(dataRoot, { recursive: true });
  await writeFile(gmailTokenPath, JSON.stringify(tokens, null, 2));
}

function dedupeApplications(applications) {
  const byId = new Map();
  for (const app of applications) {
    const existing = byId.get(app.id);
    if (!existing) {
      byId.set(app.id, app);
      continue;
    }
    existing.events = [...(existing.events || []), ...(app.events || [])];
    const latestEvent = existing.events.slice().sort((a, b) => new Date(b.date) - new Date(a.date))[0];
    existing.status = latestEvent?.type || app.status || existing.status || "applied";
    existing.statusLabel = latestEvent?.label || app.statusLabel || existing.statusLabel || existing.status;
    existing.date = String(latestEvent?.date || app.date || existing.date || new Date().toISOString()).slice(0, 10);
    existing.sourceUrl = app.sourceUrl || existing.sourceUrl;
    existing.applicationPortal = app.applicationPortal || existing.applicationPortal;
    existing.jobDescription = app.jobDescription || existing.jobDescription;
    existing.nextAction = app.nextAction || existing.nextAction;
  }
  return [...byId.values()];
}

function firstCapture(text, patterns) {
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match?.[1]) return cleanEmailValue(match[1]);
  }
  return "";
}

function cleanEmailValue(value) {
  return normalizeText(value)
    .replace(/^(the|a|an)\s+/i, "")
    .replace(/\s{2,}/g, " ")
    .trim()
    .slice(0, 160);
}

function normalizeText(text) {
  return String(text || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function firstUrl(text) {
  return String(text || "").match(/https?:\/\/[^\s)>"']+/i)?.[0] || "";
}

async function callOpenAI(body) {
  if (!process.env.OPENAI_API_KEY) {
    return {
      answer:
        "OpenAI is not configured. Set OPENAI_API_KEY in the terminal before starting the app to enable resume and cover-letter chat.",
      missingKey: true
    };
  }

  const messages = [
    {
      role: "system",
      content:
        "You are a precise career application assistant. Use the user's resume, job history, target roles, and chat history as context. Give concrete resume edits, cover-letter drafts, and application strategy. Do not invent experience."
    },
    ...(body.messages || [])
  ];

  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model: process.env.OPENAI_MODEL || "gpt-4o-mini",
      messages,
      temperature: 0.3
    })
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`OpenAI request failed: ${response.status} ${text.slice(0, 180)}`);
  }
  const data = await response.json();
  return { answer: data.choices?.[0]?.message?.content || "" };
}

async function readJson(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function sendHtml(res, status, html) {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><html><body>${html}</body></html>`);
}

function stableId(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return `rec_${Math.abs(hash)}`;
}
