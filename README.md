# Shortlist

**[Try Shortlist](https://shortlist-three-pi.vercel.app/)** · [Open your workspace](https://shortlist-three-pi.vercel.app/#overview)

Search public job sources, compare roles with your résumé, track applications and export drafts without an account. Applications, drafts and résumés persist in the current browser. Avoid shared devices.

## Online workspace

- **Discover** runs on Vercel Functions. It queries public job feeds and reports unavailable sources. Some sites require a provider key or block automated requests. Company board search also works directly with Greenhouse.
- **My profile** reads PDF and DOCX files in the browser. Paste text for scanned PDFs. Skill matching works without a model key.
- **AI and search providers** are optional. Enter your own keys under My profile. They remain in tab memory until reload. Requests send the relevant keys and inputs through the API to the provider. Provider quotas and charges may apply. No shared provider account is configured.
- **Outreach** can export .eml files or open Gmail. To send directly, enable the Gmail API for a Google Web OAuth client, add your Google account to the test audience if needed, and authorize the JavaScript origin `https://shortlist-three-pi.vercel.app`. Enter only the client ID, then grant the sending permission. The browser talks directly to Google. Review each batch before confirming. Check Sent manually after any uncertain delivery.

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
