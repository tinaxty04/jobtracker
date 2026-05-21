(function attachJobTrackerParser(global) {
  const DEFAULT_RULES = {
    accounts: ["Personal", "School", "Work"],
    scanDomains: [
      "mail.google.com",
      "outlook.live.com",
      "outlook.office.com",
      "linkedin.com",
      "greenhouse.io",
      "lever.co",
      "workdayjobs.com",
      "myworkdayjobs.com",
      "ashbyhq.com",
      "smartrecruiters.com",
      "icims.com",
      "successfactors.com"
    ],
    statuses: [
      {
        id: "applied",
        label: "Applied",
        patterns: [
          "received your application",
          "application has been received",
          "thank you for applying",
          "thanks for applying",
          "your application for",
          "we have received your application",
          "application submitted"
        ]
      },
      {
        id: "oa",
        label: "OA invitation",
        patterns: [
          "online assessment",
          "coding assessment",
          "technical assessment",
          "hackerrank",
          "codesignal",
          "take-home assessment",
          "assessment invitation"
        ]
      },
      {
        id: "oa_completed",
        label: "OA completed",
        patterns: [
          "assessment completed",
          "submitted your assessment",
          "completed the assessment",
          "thank you for completing",
          "we received your assessment"
        ]
      },
      {
        id: "round_1",
        label: "1st round",
        patterns: [
          "schedule an interview",
          "interview invitation",
          "meet with the team",
          "phone screen",
          "technical interview",
          "onsite interview"
        ]
      },
      {
        id: "rejected",
        label: "Rejected",
        patterns: [
          "not moving forward",
          "will not be moving forward",
          "decided to pursue other candidates",
          "unable to offer",
          "unfortunately",
          "not selected"
        ]
      },
      {
        id: "offer",
        label: "Offer",
        patterns: [
          "offer letter",
          "pleased to offer",
          "excited to extend an offer",
          "congratulations"
        ]
      }
    ]
  };

  const EMAIL_HOSTS = new Set(["mail.google.com", "outlook.live.com", "outlook.office.com"]);

  const COMPANY_HINTS = [
    /\b(?:from|with)\s+([A-Z][A-Za-z0-9&.,' -]{1,48})(?:\s+(?:team|recruiting|talent|careers))?/i,
    /(?:Thank you for applying to|Thanks for applying to)\s+([A-Z][A-Za-z0-9&.,' -]{1,48})/i
  ];

  const ROLE_HINTS = [
    /(?:application for|applied for|for the)\s+(.{3,90}?)(?:\s+(?:role|position|job|opening|internship)|[.!?\n])/i,
    /(?:role|position|job):\s*(.{3,90}?)(?:[\n.!?]|$)/i,
    /(.{3,90}?(?:Intern|Engineer|Developer|Scientist|Analyst|Designer|Manager|Associate))(?:\s+(?:role|position|job)|[.!?\n])/i
  ];

  function normalizeText(text) {
    return String(text || "")
      .replace(/\s+/g, " ")
      .replace(/[“”]/g, "\"")
      .replace(/[‘’]/g, "'")
      .trim();
  }

  function cleanValue(value, options = {}) {
    const stripSuffix = options.stripSuffix !== false;
    let cleaned = normalizeText(value)
      .replace(/^(the|a|an)\s+/i, "")
      .replace(/\s{2,}/g, " ")
      .trim();
    if (stripSuffix) {
      cleaned = cleaned.replace(/\s+-\s+.*$/, "").replace(/\s+\|.*$/, "").trim();
    }
    return cleaned.slice(0, 96);
  }

  function findFirst(text, patterns, options) {
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) return cleanValue(match[1], options);
    }
    return "";
  }

  function matchStatuses(text, rules) {
    const lower = text.toLowerCase();
    return (rules.statuses || DEFAULT_RULES.statuses)
      .filter((status) => (status.patterns || []).some((pattern) => lower.includes(pattern.toLowerCase())))
      .map((status) => ({
        id: status.id,
        label: status.label,
        matchedPattern: (status.patterns || []).find((pattern) => lower.includes(pattern.toLowerCase())) || ""
      }));
  }

  function deriveCompany(text, pageTitle, host) {
    const direct = findFirst(text, COMPANY_HINTS);
    if (direct && !/your application|our team|talent acquisition/i.test(direct)) return direct;

    const titleCompany = findFirst(pageTitle || "", [/^(.{2,48}?)(?:\s+Careers|\s+Jobs|\s+Recruiting|\s+\|)/i]);
    if (titleCompany) return titleCompany;

    if (EMAIL_HOSTS.has(host)) return "";

    return host
      .replace(/^www\./, "")
      .split(".")
      .slice(0, -1)
      .join(".")
      .replace(/[-_]/g, " ")
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function deriveRole(text, pageTitle) {
    const direct = findFirst(text, ROLE_HINTS, { stripSuffix: false });
    if (direct) return direct;
    const titleRole = findFirst(pageTitle || "", [/^(.{3,90}?)(?:\s+-\s+|\s+\|\s+)(?:Careers|Jobs|LinkedIn|Greenhouse|Lever|Workday)/i], { stripSuffix: false });
    return titleRole || "";
  }

  function shouldScanHost(host, rules) {
    const domains = rules.scanDomains || DEFAULT_RULES.scanDomains;
    return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  }

  function parsePageSnapshot(snapshot, rules = DEFAULT_RULES) {
    const host = new URL(snapshot.url || "https://unknown.local").host;
    const sourceText = normalizeText(`${snapshot.title || ""} ${snapshot.text || ""}`);
    const statuses = matchStatuses(sourceText, rules);
    if (!statuses.length) return null;

    const company = deriveCompany(sourceText, snapshot.title, host);
    const role = deriveRole(sourceText, snapshot.title);
    const primaryStatus = statuses[statuses.length - 1];

    return {
      id: stableId(company, role || host),
      company,
      role: role || "Unknown role",
      account: snapshot.account || "Unassigned",
      sourceHost: host,
      sourceUrl: snapshot.url || "",
      sourceTitle: snapshot.title || "",
      jobDescription: deriveJobDescription(sourceText),
      applicationPortal: deriveFirstUrl(sourceText),
      dateApplied: snapshot.detectedAt || new Date().toISOString(),
      status: primaryStatus.id,
      statusLabel: primaryStatus.label,
      confidence: confidenceFor(company, role, statuses),
      events: statuses.map((status) => ({
        type: status.id,
        label: status.label,
        date: snapshot.detectedAt || new Date().toISOString(),
        sourceUrl: snapshot.url || "",
        sourceTitle: snapshot.title || "",
        matchedPattern: status.matchedPattern
      })),
      lastSeenAt: snapshot.detectedAt || new Date().toISOString()
    };
  }

  function parsePageSnapshots(snapshot, rules = DEFAULT_RULES) {
    const text = String(snapshot.text || "");
    const chunks = text
      .split(/(?=(?:Dear|Thank you for applying|Thanks for applying|Our Talent Acquisition|Your application|Unfortunately|Online assessment|Coding assessment))/gi)
      .map((chunk) => chunk.trim())
      .filter((chunk) => chunk.length > 60);
    const seen = new Set();
    const results = [];
    for (const chunk of chunks.length ? chunks : [text]) {
      const app = parsePageSnapshot({ ...snapshot, text: chunk }, rules);
      if (!app || seen.has(app.id)) continue;
      seen.add(app.id);
      results.push(app);
    }
    return results;
  }

  function deriveJobDescription(text) {
    const match = text.match(/(?:job description|about the role|responsibilities|qualifications)[:\s]+(.{80,1200})/i);
    return match ? cleanValue(match[1], { stripSuffix: false }) : "";
  }

  function deriveFirstUrl(text) {
    const match = text.match(/https?:\/\/[^\s)>"']+/i);
    return match ? match[0] : "";
  }

  function confidenceFor(company, role, statuses) {
    let score = 40 + statuses.length * 15;
    if (company) score += 20;
    if (role) score += 20;
    return Math.min(100, score);
  }

  function stableId(company, role) {
    const raw = normalizeText(`${company}|${role}`).toLowerCase();
    let hash = 0;
    for (let i = 0; i < raw.length; i += 1) {
      hash = (hash << 5) - hash + raw.charCodeAt(i);
      hash |= 0;
    }
    return `job_${Math.abs(hash)}`;
  }

  function mergeApplication(existing, incoming) {
    if (!existing) return incoming;
    const seen = new Set((existing.events || []).map(eventKey));
    const events = [...(existing.events || [])];
    for (const event of incoming.events || []) {
      const key = eventKey(event);
      if (!seen.has(key)) {
        seen.add(key);
        events.push(event);
      }
    }
    events.sort((a, b) => new Date(a.date) - new Date(b.date));
    const latest = events[events.length - 1] || incoming.events[0];
    return {
      ...existing,
      company: incoming.company || existing.company,
      role: incoming.role !== "Unknown role" ? incoming.role : existing.role,
      account: incoming.account || existing.account,
      sourceHost: incoming.sourceHost || existing.sourceHost,
      sourceUrl: incoming.sourceUrl || existing.sourceUrl,
      sourceTitle: incoming.sourceTitle || existing.sourceTitle,
      status: latest ? latest.type : incoming.status,
      statusLabel: latest ? latest.label : incoming.statusLabel,
      confidence: Math.max(existing.confidence || 0, incoming.confidence || 0),
      events,
      lastSeenAt: incoming.lastSeenAt || new Date().toISOString()
    };
  }

  function eventKey(event) {
    const day = String(event.date || "").slice(0, 10);
    return `${event.type}|${day}|${event.sourceUrl || ""}|${event.matchedPattern || ""}`;
  }

  global.JobTrackerParser = {
    DEFAULT_RULES,
    normalizeText,
    shouldScanHost,
    parsePageSnapshot,
    parsePageSnapshots,
    mergeApplication,
    stableId
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
