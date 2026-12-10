---
title: YouTube Username Extractor
emoji: 🎬
colorFrom: red
colorTo: purple
sdk: docker
app_port: 8000
pinned: false
---

# 🎬 YouTube Comment Username Extractor

Extract usernames, handles (`@author`), channel IDs, profile URLs, and comments
from any YouTube video — no API key or Google account required.

- Paste a standard, Shorts, mobile, embed, or `youtu.be` link (or an 11-char ID).
- Streams results live; deduplicates users; includes replies optionally.
- Sort by top or newest.
- Export to CSV (Excel-ready), JSON, TXT, or copy handles/profile URLs.
- Built-in random winner picker for giveaways.
- Works on desktop and mobile; add it to your home screen for an app-like view.

## Notes

- No credentials are required. Extraction runs on demand and no user data is
  stored by this Space.
- Large extractions can be slow; this Space runs on the free CPU tier and may
  sleep after long periods of inactivity.
- Built with FastAPI + the public YouTube InnerTube API. Source code:
  https://github.com/delegram-pixel/extractor
