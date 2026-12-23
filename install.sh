#!/bin/zsh
# Builds the app and keeps it running at http://127.0.0.1:8000, starting at login.
# Run it again after changing the code. ./install.sh --remove turns it off.
set -e
cd "${0:A:h}"
NAME=studio.beatcut
AGENT="$HOME/Library/LaunchAgents/$NAME.plist"
VENV="${BEATCUT_VENV:-$HOME/.beatcut/venv}"

stop() {
  launchctl bootout "gui/$UID/$NAME" 2>/dev/null || true
  # Stopping takes a moment, and starting again too early fails.
  for _ in {1..50}; do
    launchctl print "gui/$UID/$NAME" >/dev/null 2>&1 || return 0
    sleep 0.2
  done
}

if [[ "$1" == "--remove" ]]; then
  stop
  rm -f "$AGENT"
  print "BeatCut no longer starts by itself. Your songs and videos are still here."
  exit
fi

if [[ ! -x "$VENV/bin/uvicorn" ]]; then
  uv venv --allow-existing --python 3.12 "$VENV"
  uv pip install --python "$VENV/bin/python" -r backend/requirements.txt
fi
[[ -d frontend/node_modules ]] || npm --prefix frontend install
npm --prefix frontend run build
stop
if lsof -nP -iTCP:8000 -sTCP:LISTEN >/dev/null; then
  print "Something else is using port 8000. Stop ./dev.sh, then run this again."
  exit 1
fi
mkdir -p "${AGENT:h}"
cat > "$AGENT" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$NAME</string>
  <key>ProgramArguments</key><array>
    <string>$VENV/bin/uvicorn</string><string>main:app</string>
    <string>--app-dir</string><string>$PWD/backend</string>
    <string>--host</string><string>127.0.0.1</string><string>--port</string><string>8000</string>
  </array>
  <key>EnvironmentVariables</key><dict>
    <key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string>
  </dict>
  <key>WorkingDirectory</key><string>$PWD</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/dev/null</string>
  <key>StandardErrorPath</key><string>$HOME/.beatcut/app.log</string>
</dict></plist>
P
launchctl bootstrap "gui/$UID" "$AGENT"
for _ in {1..60}; do
  curl -sf http://127.0.0.1:8000/api/health >/dev/null && { print "BeatCut is running: http://127.0.0.1:8000"; exit }
  sleep 0.5
done
print "BeatCut didn't start. See ~/.beatcut/app.log"
exit 1
