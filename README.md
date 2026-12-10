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
  - **Public Web Scraper** (Default, zero setup, unlimited access)
  - **YouTube Data API v3** (Optional, if you have your own API key)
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

> **Primary host: Hugging Face Spaces** (free, no credit card).
> **Render is kept as a backup** — do not delete `render.yaml`.
> The full reasoning and comparison live in [`HOSTING.md`](HOSTING.md); read it
> before changing hosting.

The project ships with a `Dockerfile`, a Hugging Face deploy helper, a Render
blueprint, and a `Procfile`, so you can put it on a public URL once and share
that link — visitors only need a browser (desktop or phone).

### Hugging Face Spaces (primary — free, no card)
1. Create a free account at [huggingface.co](https://huggingface.co).
2. Create a **Docker** Space: [huggingface.co/new-space](https://huggingface.co/new-space)
   → name it (e.g. `yt-username-extractor`), SDK **Docker**, hardware **CPU basic (free)**, **Public**.
3. Create a **Write** access token: Settings → Access Tokens → New token.
4. From this repo, push the deploy tree to the Space:

   ```bash
   ./deploy/huggingface/deploy.sh https://huggingface.co/spaces/<your-user>/<space-name>
   ```

   When git prompts: username = your HF username, password = the access token.
5. Watch the build on the Space page. Your URL will look like
   `https://<your-user>-<space-name>.hf.space`.

> The deploy script assembles a clean Space repo (it adds the required HF
> frontmatter) and force-pushes it. The GitHub README stays untouched.
> Free Spaces sleep after long inactivity (~48 h) and wake on the next visit.

### Render (backup — may require a card)
1. Push this repository to GitHub.
2. On [render.com](https://render.com): **New → Blueprint**, pick this repo, and apply. Render reads `render.yaml` automatically.
3. Share the generated `https://<your-service>.onrender.com` URL.

> Render's free tier sleeps after 15 minutes; the first visit may take ~30–60s
> to wake up. Render may ask for a card for verification. It remains a valid
> fallback and supports custom domains.

### Railway / Fly.io / any Docker host
- **Railway:** New Project → Deploy from GitHub; it detects the `Dockerfile`.
- **Fly.io:** `fly launch` (accept the Dockerfile) then `fly deploy`.
- **Anywhere with Docker:**
  ```bash
  docker build -t yt-extractor .
  docker run -p 8000:8000 -e RATE_LIMIT_PER_MIN=60 -e MAX_LIMIT=5000 yt-extractor
  ```

### Server environment variables
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `8000` | Port to listen on (set automatically by most hosts). |
| `HOST` | `0.0.0.0` when `PORT` is set, else `127.0.0.1` | Bind address. |
| `OPEN_BROWSER` | `0` when deployed, else `1` | Auto-open a local browser on startup. |
| `MAX_LIMIT` | `0` (unlimited) | Hard cap on usernames per request; public setups use `5000`. |
| `RATE_LIMIT_PER_MIN` | `60` | Per-IP requests/minute for `/api/stream` and `/api/download`; `0` disables. |

### Phone support
The dashboard is fully responsive (stacked inputs, touch-sized buttons,
horizontally scrollable results table) and includes a web app manifest, so
visitors can use **“Add to Home Screen”** on iOS/Android for an app-like
fullscreen experience. No app store or install required.

> **Note:** YouTube may rate-limit requests coming from cloud/datacenter IPs. If
> a hosted instance starts returning empty results, try another region/host or
> run it locally.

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
| `--api-key` | Optional YouTube Data API v3 key | Direct scraper |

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
├── extractor.py         # Core extraction engine (URL parser, scraper, API v3)
├── server.py            # FastAPI backend with REST & SSE endpoints
├── cli.py               # Standalone command-line extractor
├── start.sh             # 1-click launcher for Linux / macOS (web app)
├── cli.sh               # 1-click launcher for Linux / macOS (CLI)
├── start.bat            # 1-click Windows Web App launcher
├── cli.bat              # Quick terminal runner (Windows)
├── Dockerfile           # Container image for any hosting platform
├── deploy/huggingface/  # Primary deploy path (Space frontmatter + push script)
├── render.yaml          # Render.com blueprint — kept as backup
├── Procfile             # Generic PaaS start command
├── requirements.txt     # Python package manifest
├── HOSTING.md           # Why HF is primary and Render is kept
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
