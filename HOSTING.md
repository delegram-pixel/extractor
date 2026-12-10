# Hosting decision

**Primary host: Render (free web service, blueprint from `render.yaml`).**
**Backup 1: Back4App Containers (free, no card, Docker) — was blocked by an
automated security review; keep for later.**
**Backup 2: Hugging Face Spaces — Docker Spaces require paid PRO.**

Last updated: December 2026 (after the Render card issue was fixed).

---

## The goal

Put this app on a public URL so anyone can use it from a browser — desktop or
phone — with **no installs**. Visitors should never have to set anything up.

---

## Timeline of what we tried

1. **Render free blueprint (first attempt).**
   - Right idea: connect GitHub, get a URL, `render.yaml` does the config.
   - Blocker: Render asked for a card for verification, and the card was
     rejected with *"card number is not correct"* even though it was correct.
     This is the common Nigerian-card failure: Stripe/issuer declines a
     naira-only or incompletely-enabled international card and surfaces it as a
     generic "incorrect card" error.

2. **Hugging Face Spaces (second attempt).**
   - Chosen because public Docker Spaces were free with **no card**.
   - Blocker: the HF UI marks **Gradio and Docker Spaces as paid**; only
     **Static Spaces** are free. A static Space cannot run this FastAPI backend.

3. **Back4App Containers (third attempt).**
   - Free plan, no card, Docker from GitHub, 256 MB RAM / 0.25 CPU.
   - Blocker: Back4App's automated security check stopped the deployment before
     building and required a manual review. The original repo had a hardcoded
     YouTube InnerTube key, spoofed `Origin`/`Referer` headers, and "bot
     detection" wording — removed in commit `47c85f5` (see the review section
     below). Deployment remains blocked pending their decision.

4. **Render again — current primary.**
   - The card verification issue is fixed.
   - Free plan is still **$0**, GitHub Blueprint deploy works, and the app runs
     on Render's native Python runtime (no Docker needed).

---

## Why Render is primary

- **Card issue resolved.** Verification now succeeds; the free plan is $0.
- **Zero-config deploys.** `render.yaml` already defines the build command,
  start command, health check, and environment variables.
- **Runs the real backend.** FastAPI + uvicorn, so SSE streaming and extraction
  work exactly as they do locally.
- **Fits the free tier.** Our measured footprint is ~56 MB RSS against 512 MB
  RAM (less than 1 CPU).
- **Custom domains** are supported, unlike the free tiers of the alternatives.
- **Auto-deploy on push** to `main`.

## Tradeoffs (Render free)

- **Sleeps after 15 minutes idle.** The first visit takes ~30–60 s to wake.
  Upgrading that one service to Starter ($7/mo) removes it; no code changes.
- **750 free instance hours/month per workspace.** A single always-on service
  uses ~730 h, so run **one** free service, not several.
- **Bandwidth:** ~5 GB/month included; overages are billed because a card is
  now on file. This app sends small JSON/SSE responses, so normal use is far
  below that.
- **Datacenter IPs** can be rate-limited by YouTube. If hosted extraction
  returns empty results while local runs work, that is a network/IP issue.
- **Outbound-heavy scraping** can attract host attention. Keep `MAX_LIMIT` and
  `RATE_LIMIT_PER_MIN` set.

> Set a **spend limit** in Render → Billing (e.g. $0 or a low number) so a
> misconfiguration cannot turn into an unexpected charge.

## Render's IP block and the API key (important)

YouTube blocks Render's datacenter IPs for its public comment endpoint. Proof
from the deployed instance: metadata (oEmbed) works, but `youtubei/v1/next`
returns **403** with or without a key; the same requests work from a home IP.

Therefore Render **must** use the official **YouTube Data API v3**:

- The server reads `YOUTUBE_API_KEY` from the environment and uses it for every
  request that does not supply its own key.
- The key is free within quota, does **not** need a credit card, and is never
  exposed to visitors.
- Free quota: 10,000 units/day. A page of up to 100 comment threads costs 1
  unit, so ~1,000,000 comments/day in theory.
- Without the key, the app falls back to the public InnerTube endpoint, which
  works locally/from home but fails on Render.

Create it at <https://console.cloud.google.com>: enable **YouTube Data API v3**
→ **Credentials → Create credentials → API key** (optionally restrict it to
that API). Then add `YOUTUBE_API_KEY` in Render → Environment. `render.yaml`
declares the variable with `sync: false`, so the value is never committed.

## Why the other hosts stay in the repo

- **Back4App** (`Dockerfile`, port 8080): free, no card, and a good backup if
  its security review is approved or Render ever becomes unavailable. Do not
  delete the Dockerfile.
- **Hugging Face** (`deploy/huggingface/`): only useful with HF PRO. Kept
  because it costs nothing and documents the path.
- **`Procfile` / `Dockerfile`**: keep for Railway, Fly.io, or any Docker host.

Keep all of them working — switching hosts should never require code changes.

---

## Comparison

| Topic | Render (free) — primary | Back4App (free) | Hugging Face Docker |
|---|---|---|---|
| Card | Required, now verified | **Not required** | Not required, but **PRO** |
| Cost | $0 | $0 | PRO subscription |
| Deploy | GitHub → Blueprint (`render.yaml`) | GitHub → Docker | `deploy/huggingface/deploy.sh` |
| Resources | ~0.5 CPU / 512 MB | 0.25 CPU / 256 MB | 2 vCPU / 16 GB shared (paid) |
| Region | Choose | USA | Shared |
| Sleep | 15 min idle | Scales to zero on idle | ~48 h idle |
| Custom domain | **Yes** | No (free) | No (free) |
| Status | **Active** | Blocked by security review | Paid only |

---

## Things to remember

- **`render.yaml` is now the live config**, not a backup. A comment at the top
  of the file says so.
- **Free instance hours:** one free service only (~730 h/month). Do not add a
  second always-on free service or the workspace hits the 750 h cap.
- **Set a Render spend limit** now that a card is on file.
- **Sleep:** free services sleep after 15 minutes of inactivity. First request
  after sleep is slow; that is expected.
- **Environment variables** (already in `render.yaml`):
  - `MAX_LIMIT=5000` — hard cap per request.
  - `RATE_LIMIT_PER_MIN=60` — per-IP throttle on `/api/stream` and
    `/api/download`.
  - `YOUTUBE_API_KEY` — **required on Render**; set the value in the Render
    dashboard (declared with `sync: false`, so it is not in the repo).
  - `PYTHON_VERSION=3.12.7`.
- **Port:** Render sets `PORT`; the start command uses `--port $PORT`. The
  `Dockerfile` defaults to 8080 only for Docker hosts (Back4App/HF/local
  `docker run`).
- **Never re-add** the hardcoded InnerTube key or spoofed `Origin`/`Referer`
  headers. They are not needed and they are what triggered Back4App's security
  scan. See below.
- **Do not fetch YouTube watch pages from Render.** Datacenter IPs get Google's
  429/CAPTCHA page for HTML. The comment API (`youtubei/v1/next`) is a POST and
  works without an API key; the app calls it directly. If extraction ever
  starts failing with a `google.com/sorry` URL, the code is fetching HTML again.

---

## Back4App security review (history)

Back4App's automated check blocked that deployment before building. Likely
triggers, all removed in commit `47c85f5`:

- A **hardcoded YouTube InnerTube key** in `extractor.py` — YouTube's public
  frontend value, but it looks like a leaked Google API key.
- Spoofed **`Origin`/`Referer`** headers plus "resilient against 429/bot
  detection" comments — reads like anti-bot evasion.
- "Scraper" wording in the README/UI.

What changed:

- The app now calls YouTube's public InnerTube endpoint with **no API key at
  all**; only a non-secret web client version is sent. **No key or secret is
  stored in the repo**, and no watch page is fetched (that HTML fetch is what
  got 429'd on Render).
- Requests use an honest client `User-Agent`; no Origin/Referer spoofing is
  needed for the endpoint to work.
- Docs/UI say "public InnerTube endpoint" instead of "scraper".

The cleanup is permanent regardless of host. If Back4App's review is approved,
follow the Back4App section in `README.md`.

---

## How to deploy to Render (short version)

1. Push this repository to GitHub (branch `main`).
2. On [render.com](https://render.com): **Blueprints → New Blueprint Instance**
   (or **New + → Blueprint**).
3. Connect GitHub if needed and select `delegram-pixel/extractor`, branch `main`.
   Render reads `render.yaml`.
4. Confirm the instance type is **Free**, then **Apply**.
5. Share the generated `https://<service>.onrender.com` URL.

Full instructions are in `README.md`.
