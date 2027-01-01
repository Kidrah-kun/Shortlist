# How much of a résumé needs to leave the device?

I parse PDF and DOCX files in the browser. The server queries public job boards and handles optional provider requests without a shared account.

A production check returned 100 openings across four sources. A fresh browser session had no access to the original tracker. Browser storage also means applications stay on that device unless exported.

## Data flow

```mermaid
flowchart LR
    A["Job boards"] --> B["Node.js API"] --> C["Skill matching"] --> D["Tracker"]
```

[Open workspace](https://shortlist-three-pi.vercel.app/) · [Project guide](../../README.md)
