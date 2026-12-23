#!/bin/zsh
# Starts the BeatCut Studio backend (:8000) and frontend (:5173). Ctrl+C stops both.
# ./dev.sh --phone also lets your phone in, on the same Wi-Fi, with a private link.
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

if [[ "$1" == "--phone" ]]; then
  KEY_FILE="$HOME/.beatcut/phone-key"
  # Kept between runs, so a link saved on the phone keeps working.
  [[ -s "$KEY_FILE" ]] || (umask 077; mkdir -p "${KEY_FILE:h}"; openssl rand -hex 12 > "$KEY_FILE")
  export BEATCUT_PHONE_KEY="$(<"$KEY_FILE")"
  ADDRESS="$(ipconfig getifaddr en0 || ipconfig getifaddr en1 || true)"
  if [[ -n "$ADDRESS" ]]; then
    print "\nOn your phone, open: http://$ADDRESS:5173/?key=$BEATCUT_PHONE_KEY"
    print "Anyone with this link on your Wi-Fi can use the app, so keep it private.\n"
  else
    print "\nThis Mac isn't on Wi-Fi, so your phone can't connect.\n"
  fi
fi

# The installed copy uses the same port and files, so pause it while this runs.
AGENT="$HOME/Library/LaunchAgents/studio.beatcut.plist"
if launchctl print "gui/$UID/studio.beatcut" >/dev/null 2>&1; then
  launchctl bootout "gui/$UID/studio.beatcut"
  trap 'kill $(jobs -p) 2>/dev/null; wait; launchctl bootstrap "gui/$UID" "$AGENT"' EXIT
else
  trap 'kill $(jobs -p) 2>/dev/null' EXIT
fi
trap 'exit 130' INT TERM
"$VENV/bin/uvicorn" main:app --app-dir backend --reload --reload-dir backend --host 127.0.0.1 --port 8000 &
npm --prefix frontend run dev &
wait
