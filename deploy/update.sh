#!/bin/sh
# Pulls the app image and restarts the app only when the image changed. Place it next to compose.yaml and run it
# from cron, for example every 5 minutes. It prints a line only when it updated something. See docs/self-hosting.md.
set -eu
cd "$(dirname "$0")"

before=$(docker compose images -q app 2>/dev/null || true)
# compose prints progress even with -q; show it only when something fails
out=$(docker compose pull -q app 2>&1) || { echo "$(date -Is) pull failed: $out"; exit 1; }
out=$(docker compose up -d app 2>&1) || { echo "$(date -Is) start failed: $out"; exit 1; }
after=$(docker compose images -q app)

if [ "$before" != "$after" ]; then
  echo "$(date -Is) app updated: ${before:-none} -> $after"
  # Old app images are not needed any more; this keeps the SD card from filling up
  docker image prune -f >/dev/null
fi
