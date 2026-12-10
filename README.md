# 🎬 YouTube Comment Username Extractor

A fast, modern application to extract usernames, handles (`@author`), channel IDs, profile URLs, and comments from any YouTube video link.

---

## ✨ Features

- **Zero Setup Required**: Uses a high-speed direct InnerTube engine — **no Google Cloud account or API quota required**.
- **Supports All YouTube URLs**: Standard video links, shortened `youtu.be` links, YouTube Shorts, mobile links, and embed URLs.
- **Real-Time Live Streaming**: Usernames stream directly into the dashboard via Server-Sent Events (SSE) with live progress and velocity stats.
- **Smart Deduplication**:
  - **Unique Usernames Mode** (1 entry per user, perfect for giveaways, raffles, and lead lists)
  - **All Comments Mode** (includes repeat commenters)
- **Powerful Export Options**:
  - 📋 **Copy to Clipboard**: `@handles`, clean usernames (without `@`), or full profile URLs
  - 📥 **Export to CSV**: UTF-8 with BOM (Excel-ready) containing username, channel ID, profile URL, likes, comment text, and timestamp
  - 📥 **Export to JSON**: Structured data for developers
  - 📥 **Export to TXT**: Clean plain-text list (one username per line)
- **🎲 Built-in Raffle & Contest Winner Picker**:
  - Pick 1 or multiple random winners from the extracted user pool
  - Option to exclude the video creator / channel owner
  - Celebration animations and confetti
- **Dual Engine Architecture**:
  - **YouTube Public Web Endpoint** (default, zero setup, no key required)
  - **YouTube Data API v3** (optional, if you have your own API key)
- **Dual Mode (Web UI & CLI)**: Use the interactive browser dashboard or run headless in the terminal.

---

## 🚀 Quick Start

**Requirements:** Python 3.9+ and an internet connection.

### Windows
Double-click `start.bat` (web dashboard) or run `cli.bat` for the terminal version.
Both expect a virtual environment at `.venv`; create it once with:

```bat
python -m venv .venv
".venv\Scripts\python.exe" -m pip install -r requirements.txt
```

### Linux / macOS
Use the provided helper scripts — they create the virtual environment and install
dependencies automatically on first run:

```bash
chmod +x start.sh cli.sh   # once
./start.sh                 # web dashboard → http://127.0.0.1:8000
./cli.sh "VIDEO_URL"       # terminal extractor
```

Or run it manually:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python server.py
```

The web dashboard is served at **http://127.0.0.1:8000** and opens automatically.

---

## 🌍 Host It Online (no installs for your users)

> **Primary host: Render** (free blueprint, `render.yaml`; card verified).
> **Backups:** Back4App Containers (free, no card, Docker — currently blocked by
> its security review) and Hugging Face Spaces (Docker now requires paid PRO).
> The full reasoning, timeline, and comparison live in [`HOSTING.md`](HOSTING.md);
> read it before changing hosting.

The project ships with a Render blueprint, a `Dockerfile`, a `Procfile`, and a
Hugging Face deploy helper, so you can put it on a public URL once and share
that link — visitors only need a browser (desktop or phone).

### Render (primary — free)
1. Push this repository to GitHub (branch `main`).
2. On [render.com](https://render.com): **Blueprints → New Blueprint Instance**
   (or **New + → Blueprint**), connect GitHub, and select
   `delegram-pixel/extractor`. Render reads `render.yaml` automatically.
3. Confirm the instance type is **Free**, then **Apply**.
4. Share the generated `https://<your-service>.onrender.com` URL.

> Render's free tier sleeps after 15 minutes; the first visit may take ~30–60s
> to wake up. Set a **spend limit** in Render → Billing now that a card is on
> file. Upgrading that one service to Starter ($7/mo) removes the sleep.

#### Render needs a YouTube API key

YouTube blocks Render's datacenter IPs for its public comment endpoint, so
Render deployments must use the official YouTube Data API v3. It is free within
quota and does **not** need a credit card:

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create
   a project (any name).
2. **APIs & Services → Library** → search **YouTube Data API v3** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**.
4. (Recommended) Edit the key → **API restrictions** → restrict it to
   **YouTube Data API v3**.
5. In Render: your service → **Environment** → add `YOUTUBE_API_KEY` with that
   value → **Save** (this redeploys).

> Free quota is 10,000 units/day. Fetching a page of up to 100 comments costs
> 1 unit, so the free quota covers roughly 1,000,000 comments/day. The key is
> used server-side and is never sent to visitors.

If `YOUTUBE_API_KEY` is not set, the app falls back to YouTube's public
InnerTube endpoint — which works from home/residential IPs but is blocked on
Render.

### Back4App Containers (backup — free, no card)
The free plan needs no credit card, but Back4App's automated security review
currently blocks this repo before building. Once that is resolved (or for a
fresh account), use:

1. Sign up at [back4app.com](https://www.back4app.com).
2. **Containers → New App → Web Deployment → Connect GitHub**, then authorize
   the `delegram-pixel/extractor` repository.
3. Configure: **Branch** `main`, **Root directory** `/`, **Dockerfile**
   `Dockerfile`, **Port** `8080`.
4. Add environment variables: `MAX_LIMIT=1000`, `RATE_LIMIT_PER_MIN=60`.
5. Deploy and share the public HTTPS URL.

> Free plan: 0.25 CPU / 256 MB RAM / 100 GB transfer, USA region. The app uses
> ~56 MB, so it fits comfortably.

### Hugging Face Spaces (optional — Docker now requires PRO)
The `deploy/huggingface/` helper still works, but Hugging Face now marks
Gradio/Docker Spaces as paid; only Static Spaces are free, and this app needs a
backend. Use this path only if you have HF PRO:

```bash
./deploy/huggingface/deploy.sh https://huggingface.co/spaces/<your-user>/<space-name>
```

The script assembles a clean Space repo (with the required HF frontmatter) and
force-pushes it, so the GitHub README stays untouched. The Space URL looks like
`https://<your-user>-<space-name>.hf.space`.

### Railway / Fly.io / any Docker host
- **Railway:** New Project → Deploy from GitHub; it detects the `Dockerfile`.
- **Fly.io:** `fly launch` (accept the Dockerfile) then `fly deploy`.
- **Anywhere with Docker:**
  ```bash
  docker build -t yt-extractor .
  docker run -p 8000:8080 -e RATE_LIMIT_PER_MIN=60 -e MAX_LIMIT=5000 yt-extractor
  ```

### Server environment variables
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` local, `8080` in Docker | Port to listen on (hosts set it automatically). |
| `HOST` | `0.0.0.0` when `PORT` is set, else `127.0.0.1` | Bind address. |
| `OPEN_BROWSER` | `0` when deployed, else `1` | Auto-open a local browser on startup. |
| `MAX_LIMIT` | `0` (unlimited) | Hard cap on usernames per request; public setups use `5000`. |
| `RATE_LIMIT_PER_MIN` | `60` | Per-IP requests/minute for `/api/stream` and `/api/download`; `0` disables. |
| `YOUTUBE_API_KEY` | *(empty)* | Optional server-side YouTube Data API v3 key. **Required on Render** (its IPs are blocked by the public endpoint). Free quota, no card. |

### Phone support
The dashboard is fully responsive (stacked inputs, touch-sized buttons,
horizontally scrollable results table) and includes a web app manifest, so
visitors can use **“Add to Home Screen”** on iOS/Android for an app-like
fullscreen experience. No app store or install required.

> **Note:** YouTube may rate-limit requests coming from cloud/datacenter IPs.
> Render is known to get Google's 429/CAPTCHA page for YouTube **HTML** pages,
> which is why the app calls the comment endpoint directly (no key, no page
> fetch). If hosted extraction returns empty results while local runs work,
> check the runtime logs for a `google.com/sorry` URL.

---

## 💻 Command Line Interface (CLI)

You can also run extractions directly from the terminal with `cli.bat`, `./cli.sh`, or `python cli.py`:

```bash
# Extract 50 unique usernames from a video
./cli.sh "https://www.youtube.com/watch?v=jNQXAC9IVRw" --limit 50

# Save directly to a CSV file
./cli.sh "https://www.youtube.com/watch?v=jNQXAC9IVRw" --limit 500 -o usernames.csv

# Save to JSON
./cli.sh "https://youtu.be/jNQXAC9IVRw" --limit 100 -o users.json

# Stream raw handles to stdout (for piping to other scripts)
./cli.sh "https://www.youtube.com/watch?v=jNQXAC9IVRw" --limit 20 --raw

# Extract newest comments first without replies
./cli.sh "https://www.youtube.com/watch?v=jNQXAC9IVRw" --sort newest --no-replies
```

### CLI Arguments
| Flag | Description | Default |
|---|---|---|
| `url` | YouTube video link or 11-char Video ID | *(Required)* |
| `-l`, `--limit` | Maximum usernames to extract (`0` for all/unlimited) | `100` |
| `-s`, `--sort` | Sort order: `top` (popular) or `newest` | `top` |
| `--no-unique` | Allow duplicate users from multiple comments | `Unique only` |
| `--no-replies` | Exclude comment replies (top-level comments only) | `Replies included` |
| `-o`, `--output` | Output file path (`.csv`, `.json`, `.txt`) | Console output |
| `--raw` | Print handles only to stdout (one per line) | `False` |
| `--api-key` | Optional YouTube Data API v3 key | Public web endpoint |

---

## 🛠️ Project Structure

```
yt-comment-extractor/
├── .venv/               # Python virtual environment (created locally, git-ignored)
├── static/
│   ├── index.html       # Web dashboard with glassmorphism UI & live streaming
│   ├── style.css        # Responsive dark theme styling (desktop + mobile)
│   ├── app.js           # Client logic (SSE stream, exports, search, raffle)
│   ├── manifest.webmanifest  # Installable web app metadata
│   ├── icon.svg         # App icon (source)
│   └── icon-*.png       # 192px / 512px home-screen icons (incl. maskable)
├── extractor.py         # Core extraction engine (URL parser, InnerTube, API v3)
├── server.py            # FastAPI backend with REST & SSE endpoints
├── cli.py               # Standalone command-line extractor
├── start.sh             # 1-click launcher for Linux / macOS (web app)
├── cli.sh               # 1-click launcher for Linux / macOS (CLI)
├── start.bat            # 1-click Windows Web App launcher
├── cli.bat              # Quick terminal runner (Windows)
├── Dockerfile           # Container image (defaults to port 8080 for Back4App)
├── deploy/huggingface/  # Optional HF deploy helper (Docker Spaces need PRO now)
├── render.yaml          # Render.com blueprint — kept as backup
├── Procfile             # Generic PaaS start command
├── requirements.txt     # Python package manifest
├── HOSTING.md           # Why Render is primary; Back4App + HF kept as backups
└── README.md            # Documentation
```

---

## 🌐 API Reference

### 1. Video Info Endpoint
```http
GET /api/info?url={youtube_url}
```
Returns video title, channel uploader, and thumbnail URL.

### 2. Real-Time SSE Stream Endpoint
```http
GET /api/stream?url={youtube_url}&limit=100&sort=top&unique=true&replies=true
```
Streams Server-Sent Events:
- `event: metadata` – Video title, uploader, thumbnail
- `event: user` – Individual extracted user object with handle, profile URL, likes, comment text
- `event: progress` – Current extraction velocity and elapsed time
- `event: done` – Summary statistics upon completion
- `event: error` – An error that occurred during extraction

### 3. Direct Download Endpoint
```http
GET /api/download?url={youtube_url}&format=csv|json|txt&limit=100&sort=top&unique=true&replies=true
```
Runs the extraction server-side and returns the requested file directly.

### 4. Export Endpoints (POST)
`POST /api/download/csv`, `/api/download/json`, `/api/download/txt` accept
`{"users": [...], "video_id": "..."}` and return the corresponding file built
from already-collected records.

---

## 🔒 Notes

- Export files are generated locally; no extracted data is stored on the server.
- CSV exports neutralize spreadsheet formula injection (values starting with
  `=`, `+`, `-`, tab, or carriage return are prefixed with `'`).
- The dashboard is same-origin and uses no cookies, so CORS credentials are
  disabled.
