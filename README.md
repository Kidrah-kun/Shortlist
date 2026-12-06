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
