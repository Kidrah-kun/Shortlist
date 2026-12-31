# Shortlist

**[Try Shortlist](https://shortlist-three-pi.vercel.app/)** · [Open the sample workspace](https://shortlist-three-pi.vercel.app/#overview)

No account required. Choose **Full-stack Intern** from the sample roles, save the opportunity and open **Outreach** to edit a draft. The browser edition supports pasted text and Greenhouse board searches. File uploads, provider integrations and Gmail require the local server.

Shortlist is a local workspace for tracking job applications. Add a listing, record its status, and see how it matches your skills and preferences. The workspace saves your data in your browser.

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

## Résumés

Upload a PDF or DOCX up to 2 MB, or paste résumé text into My profile. Shortlist extracts text locally and suggests roles based on skills. PDF extraction requires `pdftotext` (Poppler). DOCX extraction requires `unzip`.

## Find opportunities

Search public job boards and company listings from Discover. Results can be filtered by role, location, work mode, listing age, and pay. You can review a result before saving it to your tracker.

## Optional API providers

Add Groq, Gemini, or Brave Search keys in My profile. Groq and Gemini can refine résumé suggestions and generate outreach drafts. Gemini and Brave can extend job search coverage. You can also set `GROQ_API_KEY`, `GEMINI_API_KEY`, and `BRAVE_API_KEY` in the server environment.

Outreach drafts can be saved locally or exported as `.eml` files. AI requests send the relevant résumé or listing and profile data to the selected provider.

## Send through Gmail

To send directly from Shortlist, enable the Gmail API in Google Cloud and create a Web application OAuth client with `http://localhost:8080/oauth/gmail/callback` as an authorized redirect URI. Add your account as a test user if your OAuth app is in testing. Enter the client credentials when connecting Gmail, or set `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` before starting Shortlist. Use the same hostname and port in both the browser and the redirect URI.

Prepare a batch in Outreach, review the recipients and messages, and confirm sending. OAuth data, the send ledger, and saved API keys are stored locally under `~/.shortlist`.

## Public browser edition

Vercel runs `node build-public.mjs` and serves only the browser assets in `dist`. Try a fictional role, paste sample résumé text, save an application, then export an outreach draft as an .eml file. Data persists in the current browser. Use sample information on shared devices. Company board searches query Greenhouse directly.

The local edition adds multi-board discovery, document extraction, API providers and Gmail. The public deployment has no server, shared accounts or messaging credentials.
