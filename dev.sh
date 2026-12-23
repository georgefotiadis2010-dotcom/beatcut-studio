#!/bin/zsh
# Starts the BeatCut Studio backend (:8000) and frontend (:5173). Ctrl+C stops both.
set -e
cd "${0:A:h}"

# The virtualenv lives outside the project so iCloud Drive doesn't sync it.
VENV="${BEATCUT_VENV:-$HOME/.beatcut/venv}"

if [[ ! -x "$VENV/bin/uvicorn" ]]; then
  uv venv --allow-existing --python 3.12 "$VENV"
  uv pip install --python "$VENV/bin/python" -r backend/requirements.txt
fi
if [[ ! -x frontend/node_modules/.bin/vite ]]; then
  # Ask iCloud Drive to skip node_modules (thousands of small files).
  mkdir -p frontend/node_modules
  xattr -w 'com.apple.fileprovider.ignore#P' 1 frontend/node_modules
  npm --prefix frontend install
fi

trap 'kill $(jobs -p) 2>/dev/null' EXIT INT TERM
"$VENV/bin/uvicorn" main:app --app-dir backend --reload --reload-dir backend --host 127.0.0.1 --port 8000 &
npm --prefix frontend run dev &
wait
