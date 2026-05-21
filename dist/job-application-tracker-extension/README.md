# JobTracker

A local-first job application tracker with a Chrome/Edge extension and a modern webapp dashboard.

## Webapp

Run the webapp:

```bash
npm run dev
```

Then open:

```text
http://localhost:4173
```

The webapp includes:

- Total applications, interviews, OAs, no-response, and rejection metrics
- A wave-style application chart
- Quick application capture form
- Application search
- Navigation links for company, JD, LinkedIn, Glassdoor, ZipRecruiter, Handshake, and careers searches
- Recommendation alerts using application history, resume text, location, YOE, and date-posted filters
- Working SimplifyJobs GitHub ingestion
- Custom GitHub README/source URL ingestion for compatible job tables
- Resume context storage
- OpenAI chat hook for cover letters, resume edits, and role fit analysis
- Active, next-step, and archived application sections
- Extension import from Gmail/recruiting-page captures

To enable chat:

```bash
OPENAI_API_KEY=your_key npm run dev
```

For production LinkedIn, Glassdoor, ZipRecruiter, and Handshake feeds, use their official APIs, partner feeds, or approved exports. This project includes provider slots and UI, but does not bypass site access rules.

## Extension

The extension is the capture surface:

- Choose a Gmail lookback window: 3 months, 6 months, or 1 year
- Use Pull Gmail while Gmail is open to run a job-update search and parse visible results/messages
- Use Send data to push captured applications into the webapp
- A daily noon browser notification opens a Gmail job-update search so you can capture new OA, interview, rejection, and offer emails

For fully automatic background mailbox reads across every Gmail account, add Google OAuth and Gmail API access. Browser extensions cannot silently read all Gmail accounts in the background without that authorization.

## What it tracks

- Application received/submitted
- Online assessment invitations
- Online assessment completion confirmations
- Interview invitations
- Rejections
- Offers
- Dates and source pages for every detected event
- Multiple email/recruiting account labels

## Install locally

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select this folder: `/Users/mac/Desktop/jobtracker`.
5. Pin the Job Tracker extension.

## Use it

1. Open Gmail, Outlook, LinkedIn, Greenhouse, Lever, Workday, Ashby, or another configured recruiting site.
2. Open an application-related email or recruiting page.
3. Click the extension icon, choose the account label, then click the scan button.
4. The popup shows tracked applications and dated events.
5. Use Settings to add account labels, domains, or parsing phrases.

## Configuration

Open extension Settings to edit:

- Account labels, such as `Personal`, `School`, or `Work`
- Recruiting domains to scan
- Status phrases, stored as JSON
- Whether to scan all websites or only configured domains
- Whether detections are saved automatically

## Data and privacy

All data is stored in browser-local extension storage. There is no server, no analytics, and no external API. Use Export backup from Settings to save a JSON backup, or Export CSV from the popup for spreadsheet use.

## Deploy

For personal use, keep using Load unpacked. To share it:

1. Zip `manifest.json` and the `src` folder.
2. Upload the zip to the Chrome Web Store Developer Dashboard.
3. In the privacy form, disclose that page text is processed locally and not transmitted.

## Known limitations

- Gmail and recruiting sites change their markup frequently, so this extension uses visible page text instead of fragile selectors.
- Some company/role extraction may need manual correction or custom phrases.
- Browser extensions cannot read every email account in the background without provider-specific OAuth integrations. This version scans pages you open, which keeps setup simple and avoids handling email credentials.
