#!/usr/bin/env bash
# Launch the web dashboard on Linux / macOS, bootstrapping the venv if needed.
set -euo pipefail

cd "$(dirname "$0")"

PYTHON="${PYTHON:-python3}"

if [ ! -x ".venv/bin/python" ]; then
    echo "[*] Creating virtual environment in .venv ..."
    "$PYTHON" -m venv .venv
fi

echo "[*] Installing/updating dependencies ..."
.venv/bin/python -m pip install --quiet --upgrade pip
.venv/bin/python -m pip install --quiet -r requirements.txt

exec .venv/bin/python server.py "$@"
