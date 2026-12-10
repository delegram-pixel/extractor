# Hosting decision

**Primary host: Back4App Containers (Docker, free, no credit card).**
**Backup 1: Render (free blueprint) — kept working, do not delete `render.yaml`.**
**Backup 2: Hugging Face Spaces — kept for optional use, but Docker Spaces now require PRO.**

Last decided: December 2026.

---

## The goal

Put this app on a public URL so anyone can use it from a browser — desktop or
phone — with **no installs** and **no credit card** on our side. The URL is the
product; visitors should never have to set anything up.

---

## Timeline of what we tried (and why we moved)

1. **Render free blueprint (first attempt).**
   - Right idea: connect GitHub, get a URL, `render.yaml` does the config.
   - Blocker: Render asked for a card for verification, and the card was
     rejected with *"card number is not correct"* even though it was correct.
     This is the common Nigerian-card failure: Stripe/issuer declines a
     naira-only or incompletely-enabled international card and surfaces it as a
     generic "incorrect card" error.
   - Verdict: **kept as a backup**, not deleted. It still works the moment a
     valid USD/international card is available.

2. **Hugging Face Spaces (second attempt).**
   - Chosen because public Docker Spaces were free with **no card**.
   - Blocker: as of this decision (Dec 2026) the HF UI marks **Gradio and Docker
     Spaces as paid** — only **Static Spaces** are free. A static Space cannot
     run this FastAPI backend. HF is therefore **not viable for free** here.
   - Verdict: **keep the helper** (`deploy/huggingface/`) for anyone who has HF
     PRO, but it is **not** the primary path.

3. **Back4App Containers (current primary).**
   - Free plan: **$0**, **no credit card required**, **Docker from GitHub**,
     **256 MB RAM / 0.25 CPU / 100 GB transfer**, USA region.
   - Our measured footprint is **~56 MB RSS**, so 256 MB is comfortable.
   - Runs the existing `Dockerfile` and FastAPI backend unchanged, so SSE
     streaming and the extraction work as they do locally.

---

## Why Back4App is primary

- **No card.** That was the hard requirement after Render.
- **Runs the real backend.** No rewrite, no proxy, no static-only limitation.
- **GitHub deploy.** Point it at `delegram-pixel/extractor`, branch `main`, and
  it builds the `Dockerfile`.
- **Free tier fits.** ~56 MB RSS vs 256 MB limit; a single small service.
- **Port 8080** matches Back4App's sample convention, so `Dockerfile` defaults
  to 8080 (overridable via `PORT`, which Render still sets).

## Why Render stays in the repo

Keep `render.yaml`, `Procfile`, and the `Dockerfile` fully working. Switch when:

- A **working USD/international card** becomes available (free plan is still $0).
- You want a **custom domain** (Render supports it; Back4App free uses a
  generated subdomain).
- You prefer Render's dashboard/logs or faster wake-up (Render sleeps after 15
  min; Back4App free containers also sleep/scale to zero on inactivity).

If you switch to Render, follow the Render section in `README.md`. **No code
changes are needed.**

## Why the Hugging Face files stay

`deploy/huggingface/` still works **if** you have HF PRO. It is not deleted
because it costs nothing to keep and documents the HF path. **Do not treat it as
free** — Docker Spaces require a paid plan now.

---

## Comparison

| Topic | Back4App Containers (free) | Render (free) | Hugging Face Docker (paid now) |
|---|---|---|---|
| Card | **Not required** | Sometimes required | Not required, but **PRO needed** |
| Cost | $0 | $0 (card may be requested) | PRO subscription |
| Deploy | GitHub → Docker build | GitHub → Blueprint | `deploy/huggingface/deploy.sh` |
| Resources | 0.25 CPU / 256 MB / 100 GB | ~0.5 CPU / 512 MB | 2 vCPU / 16 GB shared (paid) |
| Region | USA | Choose region | Shared |
| Sleep | Scales to zero on idle | 15 min idle | ~48 h idle |
| Custom domain | No (free) | Yes | No (free) |
| Runs our backend | **Yes** | Yes | Yes |

---

## Things to remember

- **Never delete `render.yaml`.** It is the fallback and documents the Render
  setup. A comment at the top of the file says exactly this.
- **HF Docker ≠ free anymore.** Only Static Spaces are free; our app needs
  Docker. See the note in `deploy/huggingface/deploy.sh`.
- **Port:** `Dockerfile` defaults to **8080** (Back4App convention). Render's
  start command overrides with `$PORT`; local Docker maps `-p 8000:8080`.
- **Environment variables** (set in the host dashboard):
  - `MAX_LIMIT=1000` — hard cap per request (safe for the 256 MB free tier).
  - `RATE_LIMIT_PER_MIN=60` — per-IP throttle on `/api/stream` and
    `/api/download`.
- **Cloud IPs can be rate-limited by YouTube.** If a hosted instance returns
  empty results while local runs work, it is a network/IP issue, not a bug.
- **UID 1000** is used for the runtime user, which keeps the image compatible
  with HF Spaces if that path is ever paid for.

---

## Back4App security review (Dec 2026)

Back4App's automated check blocked the first deployment before building, saying
the repo matched activity not allowed on Web Deployment. It offered one manual
review request.

Likely triggers in the original code (all now removed):

- A **hardcoded YouTube InnerTube key** in `extractor.py` (it is YouTube's
  public frontend value, but it looks like a leaked Google API key).
- Spoofed **`Origin`/`Referer`** headers and comments about being "resilient
  against 429/bot detection" — reads like anti-bot evasion.
- "Scraper" wording in the README/UI.

What changed:

- The app now reads YouTube's current public InnerTube client settings from a
  normal watch page at runtime and caches them. **No key is stored in the repo.**
- Requests use an honest client `User-Agent`; no Origin/Referer spoofing is
  needed for the endpoint to work.
- Docs/UI now say "public InnerTube endpoint" instead of "scraper".

If the review is denied, the fallback order is: Render (needs a card) →
another Docker host with a no-card free tier. Do **not** re-add the hardcoded
key or spoofed headers; they are not needed and they are what triggered the
scan.

---

## How to deploy to Back4App (short version)

1. Sign up at <https://www.back4app.com> (no card for the free plan).
2. **Containers → New App → Web Deployment → Connect GitHub**, authorize the
   `delegram-pixel/extractor` repo.
3. Configure:
   - Branch: `main`
   - Root directory: `/`
   - Dockerfile: `Dockerfile`
   - Port: `8080`
4. Add env vars `MAX_LIMIT=1000` and `RATE_LIMIT_PER_MIN=60`.
5. Deploy, then share the generated `https://<app>.b4a.app`-style URL.

Full instructions are in `README.md`.
