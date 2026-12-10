# Hosting decision

**Primary host: Hugging Face Spaces (Docker, free)**
**Kept as backup: Render (free blueprint) — do not delete `render.yaml`.**

Last decided: December 2026.

---

## Why Hugging Face is primary

- **No credit card.** Hugging Face public Docker Spaces are free without a
  payment method. Render routes billing through Stripe and may ask for a card;
  Nigerian naira cards and some virtual dollar cards were declined during
  verification (issuer/3DS/AVS checks), which blocked deployment.
- **The goal is a shareable link.** Visitors should open a URL on any phone or
  desktop and use the app without installing anything. HF Spaces does that.
- **Same code.** The app is already containerised (`Dockerfile`), so no rewrite
  was needed.

## Why Render is still in the repo

`render.yaml`, `Procfile`, and the `Dockerfile` remain fully working. Keep them
for when one of these matters:

- A **working USD card** becomes available (Render's free plan is still $0).
- You want a **custom domain** (free with Render; HF free uses `*.hf.space`).
- You want **faster cold starts** (Render sleeps after 15 min; HF free Spaces
  sleep after roughly 48 h — but HF's wake-up is usually similar or slower).
- You prefer Render's dashboard/logs/workflow.

If you switch to Render, follow the Render section in `README.md`. No code
changes are needed.

## Tradeoffs of the current choice (HF)

| Topic | Hugging Face Spaces (free) | Render (free) |
|---|---|---|
| Card | Not required | Sometimes required |
| URL | `https://<user>-<space>.hf.space` | `https://<service>.onrender.com` |
| Custom domain | No (free tier) | Yes |
| Sleep | ~48 h idle | 15 min idle |
| Visibility | Space code is public | Repo is already public |
| Deploy | `deploy/huggingface/deploy.sh` | GitHub push (Blueprint) |
| Resources | 2 vCPU / 16 GB, shared | 0.5 CPU / 512 MB |
| Always-on | No | No ($7/mo to upgrade) |

## Things to remember

- The HF Space's `README.md` needs YAML frontmatter (`sdk: docker`,
  `app_port: 8000`). That is why the deploy script uses
  `deploy/huggingface/README.md` instead of the GitHub README — the GitHub
  README stays clean.
- **Never delete `render.yaml`**, even while using HF. It is the fallback and
  documents the Render setup.
- HF runs the container as a non-root user (UID 1000); the `Dockerfile`
  already creates `appuser` for this.
- Both hosts are cloud/datacenter IPs, so YouTube may rate-limit extraction
  regardless of the platform. That is a network issue, not an app bug.
- The in-app controls work the same on both hosts: `MAX_LIMIT` and
  `RATE_LIMIT_PER_MIN` are environment variables. Set them in the HF Space's
  **Settings → Variables and secrets** if you want the same public caps as
  `render.yaml` (`MAX_LIMIT=5000`, `RATE_LIMIT_PER_MIN=60`).

## How to deploy to HF (short version)

1. Create a free account at <https://huggingface.co>.
2. Create a **Docker** Space, public, CPU basic (free).
3. Create a **Write** access token (Settings → Access Tokens).
4. From this repo:

   ```bash
   ./deploy/huggingface/deploy.sh https://huggingface.co/spaces/<user>/<space>
   ```

5. Watch the build on the Space page and share the `*.hf.space` URL.

Full instructions are in `README.md`.
