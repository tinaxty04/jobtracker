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
- Backend Gmail ingestion agent
- Backend recommendation agent that runs at 10:00 and 18:00 while the server is running
- High-relevance job alerts with keyword matches and cover-letter drafts

To enable chat:

```bash
OPENAI_API_KEY=your_key npm run dev
```

To enable Gmail API sync:

1. Create a Google Cloud OAuth client for a desktop/web app.
2. Add this redirect URI:

```text
http://localhost:4173/api/gmail/oauth/callback
```

3. Start the server with credentials:

```bash
GOOGLE_CLIENT_ID=your_client_id GOOGLE_CLIENT_SECRET=your_client_secret npm run dev
```

4. In the webapp Settings section, click Connect Gmail, complete Google consent, then click Sync Gmail.

Gmail tokens are stored locally at `data/gmail-tokens.json`. The Gmail scope is read-only: `https://www.googleapis.com/auth/gmail.readonly`.

## API Keys

Create a local `.env` file or pass these when starting `npm run dev`:

- `GOOGLE_CLIENT_ID`: required for Google sign-in and Gmail API sync.
- `GOOGLE_CLIENT_SECRET`: required for Google sign-in and Gmail API sync.
- `GOOGLE_REDIRECT_URI`: optional. Defaults to `http://localhost:4173/api/gmail/oauth/callback`.
- `OPENAI_API_KEY`: optional. Enables Resume & Chat responses.
- `OPENAI_MODEL`: optional. Defaults to `gpt-4o-mini`.

You do not need API keys for the SimplifyJobs GitHub feed. LinkedIn, Glassdoor, ZipRecruiter, and Handshake only need keys if you use their official APIs or partner feeds later.

## Backend Agents

The local server runs two agents:

- Gmail agent: pulls application history and follow-up emails through the Gmail API when Gmail is connected.
- Recommendation agent: searches configured job sources, reads job descriptions where possible, filters out irrelevant or senior roles, checks country/city scope, ranks matches against application history, resume text, and chat context, and writes tailored cover-letter drafts.

The recommendation agent runs automatically at 10:00 and 18:00 local time as long as `npm run dev` is running. Manual runs are available from Recommended Jobs.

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
