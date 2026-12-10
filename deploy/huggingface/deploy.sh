#!/usr/bin/env bash
#
# Deploy this app to a Hugging Face Docker Space.
#
# NOTE: Hugging Face now marks Docker Spaces as a PAID (PRO) feature; only
# Static Spaces are free. This app needs a Python backend, so it cannot run as
# a free static Space. Use this helper only if you have HF PRO. The primary
# free host is Back4App Containers — see HOSTING.md and the README.
#
# The Space repo needs README.md frontmatter (sdk: docker, app_port), which we
# don't want in the GitHub README. So this script assembles a clean deploy tree
# in a temp directory and force-pushes it to the Space repository.
#
# Usage:
#   ./deploy/huggingface/deploy.sh https://huggingface.co/spaces/<user>/<space>
#
# Authentication:
#   Create a Hugging Face token with "Write" access (Settings -> Access Tokens).
#   When git asks:
#     username = your Hugging Face username
#     password = the access token
#
set -euo pipefail

SPACE_REMOTE="${1:-}"
if [ -z "$SPACE_REMOTE" ]; then
    echo "Usage: $0 https://huggingface.co/spaces/<user>/<space>" >&2
    exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "[*] Assembling Space files in $TMP"
cp "$ROOT/extractor.py" "$ROOT/server.py" "$ROOT/requirements.txt" "$ROOT/Dockerfile" "$TMP/"
cp "$ROOT/.dockerignore" "$TMP/.dockerignore"
cp -r "$ROOT/static" "$TMP/static"
cp "$ROOT/deploy/huggingface/README.md" "$TMP/README.md"

cd "$TMP"
git init -q
git symbolic-ref HEAD refs/heads/main
git add .
git -c user.name="deploy-helper" -c user.email="deploy@localhost" \
    commit -q -m "Deploy YouTube Username Extractor"

git remote add space "$SPACE_REMOTE"
echo "[*] Pushing to $SPACE_REMOTE (you may be asked for your HF username + token)"
git push --force space main

echo "[+] Done. Open your Space page to watch the build:"
echo "    $SPACE_REMOTE"
