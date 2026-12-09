# Shortlist

Shortlist is a local workspace for tracking job applications. Add a listing, record its status, and see how it matches your skills and preferences. The workspace saves your data in your browser.

## Run locally

Install Node.js 22 or newer, then run:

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
