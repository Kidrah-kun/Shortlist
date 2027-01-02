![Project banner](docs/showcase/banner.svg)

[![Project checks](https://github.com/Kidrah-kun/Shortlist/actions/workflows/checks.yml/badge.svg)](https://github.com/Kidrah-kun/Shortlist/actions/workflows/checks.yml)

# Shortlist

[Architecture and decisions](docs/showcase/engineering.md) · [Open workspace](https://shortlist-three-pi.vercel.app/)

No login or provider key is needed for public listings, local résumé matching, application tracking and draft downloads. To switch browsers, open **Applications → Move applications between browsers**. Export the JSON summary and import it in the other browser. Matching titles at the same employer are skipped. Only title, employer and current stage transfer. Keep the file private.

<details><summary>Watch the walkthrough</summary>

![Walkthrough](docs/showcase/tour.gif)

</details>

**[Try Shortlist](https://shortlist-three-pi.vercel.app/)** · [Open your workspace](https://shortlist-three-pi.vercel.app/#overview)

Search public job sources, compare roles with your résumé, track applications and export drafts without an account. Applications, drafts and résumés persist in the current browser. Avoid shared devices.

## From résumé to applications

1. Choose **Continue with Google** or explore as a guest. Upload a PDF or DOCX in **My profile**. Automatic matching starts by default. Check the suggested name, sending address and skills before sending. You can edit these fields and rerun **Match my résumé**.
2. The local matcher searches up to eight terms across available public feeds and presents up to 100 results. HN employer posts include original links. Remote entries outside your region require manual eligibility checks. Coverage varies and listings can expire.
3. Choose **Refine results** to sort by fit, date, INR pay or contact type. Filter by title level, contract type, location, mode, source, skills, companies, age, compensation and regional flags. Filters persist in this browser. Review posting excerpts and save up to 25 drafts. Recruiter inquiries stay separate from direct applications.
4. Choose **Select email applications** for listings with direct submission instructions. Check each address, subject, résumé and body. **Review selected emails** shows the exact batch. Confirm once to send through a connected Gmail account. Only explicit email applications advance from Saved to Applied on confirmed delivery. A sent message does not establish employer acceptance.
5. For employer forms, [download the extension](https://github.com/Kidrah-kun/Shortlist/releases/latest), unpack it and use Load unpacked in Chrome developer mode. Click its toolbar icon on a trusted employer page. **Fill application on this page** saves the entered contact details locally and fills compatible empty fields. Review all answers and submit on the employer website. **Forget saved details** clears the extension profile.

### Privacy and limits

Manual opportunities and existing unsent drafts use the same saved résumé library as finder results. Shortlist uses the role title first, then description and saved track labels. Choose a PDF in the editor when several files match. A saved choice stays with the draft through review and email export. Use the contact source link to record where an address came from. A recipient verification hold blocks review, Gmail and email export until cleared. Saved-role drafting follows your checked roles and leaves the send queue empty.

Résumé matching sends role terms and search filters to the search service. Local draft preparation uses matching skills and relevant lines from the résumé or profile. Addresses come from public job descriptions and structured application contacts. They are suggestions, not identity checks. Shortlist does not guess addresses or send unattended messages. The verified Gmail account must match your application email if provided. Without OAuth, open a draft in Gmail or download an email file. Attach the résumé yourself when composing in Gmail.

The extension has access to the active tab on click. Save listing includes up to 4,000 characters of selected text in a URL fragment. Avoid selecting personal information. Browser history may retain that fragment. Contact details held by the extension are separate from the web profile.

## Free job coverage

**HireDoor and FirstHire** are available in Discover and included automatically in Outreach. Shortlist reads HireDoor’s public job index and FirstHire’s India directories, checks individual postings and retains the original link with each draft. The finder checks up to three pages per run, with up to 15 HireDoor and 9 FirstHire postings per page. Use **Search more** to continue when more pages are available. A listing may only offer a web form. Enable **Also save matching roles without email** to keep those opportunities in Applications.

The search uses public pages without a paid search key. It skips expired listings with a published end date and does not use a board’s reporting address as a recruiter. Confirm any special subject line, required links and eligibility in the original posting before sending.

Shortlist searches Remote OK, Jobicy, Himalayas and Remotive, plus direct listings from CRED on Lever and Sarvam on Ashby. Each result links to the original posting. These sources supplement Greenhouse, AICTE, HN and the public Indian boards. Select sources under **Find opportunities → Job boards and sources**. Existing saved filters retain their selections.

When a board refuses requests or limits traffic, Shortlist pauses queries to that board for five minutes on the current server instance. Recent results for the same filters may be reused for up to an hour and are labelled during outages. Direct board links remain available. Coverage depends on board access, listing dates and geography. Portal listings can be saved without generating email addresses.

## Online workspace

- **Discover** runs on Vercel Functions. It queries public job feeds and reports unavailable sources. Some sites require a provider key or block automated requests. Company board search also works directly with Greenhouse.
- **My profile** reads PDF and DOCX files in the browser. Paste text for scanned PDFs. Skill matching works without a model key.
- **AI and search providers** are optional. Enter your own keys under My profile. They remain in tab memory until reload. Requests send the relevant keys and inputs through the API to the provider. Provider quotas and charges may apply. No shared provider account is configured.
- **Find contacts & prepare emails** in Outreach searches recent and undated public postings. Upload a résumé or import a review file, then optionally specify companies, recruiter names, roles, location and referral preferences. Company and role queries go to public sources. The browser matches names, selects a résumé, and prepares editable messages locally. Coverage depends on employers publishing recruiting addresses in supported feeds. Shortlist skips ambiguous contacts and previously drafted addresses. Check the posting, recipient, attachment and any regional restrictions before approving a Gmail batch. Only confirmed direct email applications advance to Applied. Referrals and applications requiring a separate portal submission remain in their current stage.
- Public searches try XMLHttpRequest when browser fetch fails or the service returns a transient error. If both fail, a read-only JSON resource accepts only public filters in the URL. Cancellation, validation failures, rate limits, provider requests and Gmail sends do not trigger this fallback. Partial coverage is shown when feeds stall. Outreach can also save matching portal listings without creating an email. It checks explicit batch years against your chosen or inferred graduation year. Verify listing details before sending, especially for unpaid roles and Carrerlift postings, which stay unselected.
- **Outreach** supports Gmail for approved testers on the hosted site. Sign-in requests email identification and Gmail sending permission. Google opens in a separate window when available and returns to the production origin, where Shortlist checks the request state and clears the URL fragment. The browser verifies Google’s signed identity with public keys fetched through the hosted API. The Gmail access token lives in tab memory and goes only to Google. Reconnect after reload or expiry. **Check Gmail connection** tests Google’s public API without accessing a mailbox. **Test delivery** sends one attachment-free message to the connected account after confirmation. Check Sent before retrying uncertain deliveries. Other users can export .eml files or choose **Use another OAuth client** with the Gmail API enabled and this site registered as a JavaScript origin. Never enter a client secret in the hosted app.

## Server and tests

`api/[action].js` handles search, résumé analysis and drafting using the same services as the desktop server. No user-specific secrets or jobs are written to server storage. Run `npm ci`, `npm test` and `npm run build` to validate the Vercel build. The static directory alone does not supply the API.

## Walk through one application

1. Paste a sample résumé into **My profile** and review the suggested roles.
2. Use **Discover** to find a listing. Save it, update its status and compare the requirements with your skills.
3. Draft a message in **Outreach** and export it as an `.eml` file. Gmail access is optional.

## Code map

| Area | Entry point |
| --- | --- |
| Browser workflow and job records | [app.js](app.js) and [jobs.js](jobs.js) |
| Résumé analysis | [resume.js](resume.js) |
| Discovery and cached searches | [discovery.js](discovery.js) and [search-cache.js](search-cache.js) |
| Local HTTP service and Gmail integration | [server.mjs](server.mjs) and [gmail.mjs](gmail.mjs) |

## Run locally

Install Node.js 22 or newer, then run the following commands.

```sh
npm ci
npm start
```

Open [Shortlist](http://localhost:8080).

## Local résumé extraction

Upload a PDF or DOCX up to 2 MB, or paste résumé text into My profile. Shortlist extracts text locally and suggests roles based on skills. PDF extraction requires `pdftotext` (Poppler). DOCX extraction requires `unzip`.

## Find opportunities

Search public job boards and company listings from Discover. Results can be filtered by role, location, work mode, listing age, and pay. You can review a result before saving it to your tracker.

## Optional API providers

Add Groq, Gemini, or Brave Search keys in My profile. Groq and Gemini can refine résumé suggestions and generate outreach drafts. Gemini and Brave can extend job search coverage. You can also set `GROQ_API_KEY`, `GEMINI_API_KEY`, and `BRAVE_API_KEY` in the server environment.

Outreach drafts can be saved locally or exported as `.eml` files. AI requests send the relevant résumé or listing and profile data to the selected provider.

## Local Gmail setup

To send directly from Shortlist, enable the Gmail API in Google Cloud and create a Web application OAuth client with `http://localhost:8080/oauth/gmail/callback` as an authorized redirect URI. Add your account as a test user if your OAuth app is in testing. Enter the client credentials when connecting Gmail, or set `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` before starting Shortlist. Use the same hostname and port in both the browser and the redirect URI.

Prepare a batch in Outreach, review the recipients and messages, and confirm sending. OAuth data, the send ledger, and saved API keys are stored locally under `~/.shortlist`.

## Try the workflow

Load the unpacked [Chrome extension](chrome-clipper) from chrome://extensions in developer mode. Select public listing text, click the extension icon and choose Save listing. Check the title and URL, then enter the employer. The extension drops query parameters and fragments, so check links that require them. Open the saved role to export an all-day iCalendar follow-up. Discovery can check your saved filters hourly with permission while the tab stays open. Browser suspension can delay checks.

Role similarity uses cosine distance converted to similarity over a hand-built skill-to-role projection. It adds at most ten points. Review missing skills manually. The vocabulary is finite and the score does not predict hiring outcomes.

## Hosted API

POST JSON from the same origin. The limit is 180,000 bytes and 40 requests per minute per IP per warm instance. Inspect Server-Timing for handler latency. Logs contain route, duration and status. Search snapshots stay in browser storage. No shared cache holds private queries.

| Path | Input | Output |
| --- | --- | --- |
| /api/discover | keywords, sources, location and filters | jobs and source results |
| /api/draft | provider, keys, job and profile | draft |
| /api/resume-roles | provider, keys and resumeText | role suggestions |
| /api/sync | empty object for config, Google credential to read, plus jobs and version to write | clientId, snapshot or new version |

Set GOOGLE_CLIENT_ID for a Google web client with the deployment origin and DATABASE_URL for TLS PostgreSQL in the hosting environment to enable optional backup. The database role needs table creation on first use. A stale version returns 409. Backups contain title, employer and stage only. Restore merges by title and employer. Sign-in is independent of Gmail permissions.

Run npm test for isolated PostgreSQL and provider fixtures. Run node load.mjs for an in-process configuration benchmark excluding HTTP and database time.

### Local container

Build with `docker build -t shortlist .` and publish only to loopback with `docker run --rm -p 127.0.0.1:8080:8080 shortlist`. The personal server uses local storage and optional user credentials. Do not expose it publicly. Vercel uses the separate hosted API. Identical anonymous default previews share a two-minute in-process cache. Other searches bypass it. Run node load.mjs to check local handler overhead.

### Private application reviews

In the hosted app, open **Applications → Import review file** to load a local Shortlist review JSON file. The preview counts new roles and drafts. Confirming merges new listing URLs into this browser and skips duplicates. Keep the original file private. Summary exports omit drafts and PDFs.

Open **Outreach → Edit draft** to edit the recipient, message and résumé selection. **Save and review email** shows the final message and attachment before Gmail submission. A batch can contain different PDFs. The original sender must match the connected mailbox. Replace bracketed placeholders first. Confirmed direct applications advance to Applied. Inquiries and listings requiring a separate portal submission track email activity independently. Update their application stage manually after applying.
