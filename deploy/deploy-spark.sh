#!/usr/bin/env bash
# Deploys Inkwell to the DGX Spark and serves it privately on your tailnet.
#
#   deploy/deploy-spark.sh [ssh-host]        (default host: gx10)
#
# What it does:
#   1. Copies web/ and server/ to ~/inkwell on the Spark, stamping the version
#      (git tag or commit) so installed apps get the "Update now" prompt.
#   2. Runs the static server as a systemd user service on 127.0.0.1:8790.
#   3. Publishes it at https://<spark>.<tailnet>.ts.net/ with `tailscale serve`
#      (tailnet only, not Funnel). If Tailscale needs root, it prints the one
#      sudo command to run.
#   4. If an OpenAI-compatible model server answers on 127.0.0.1:$MODEL_PORT
#      (default 8000, e.g. vLLM), publishes it on the same address under /v1, so the
#      app's model "Base URL" is simply https://<spark>.<tailnet>.ts.net/v1
set -euo pipefail

HOST="${1:-gx10}"
REMOTE_DIR='~/inkwell'
PORT=8790
MODEL_PORT="${MODEL_PORT:-8000}"
cd "$(dirname "$0")/.."

VERSION="$(git describe --tags --always --dirty 2>/dev/null || date +%Y%m%d%H%M)-spark"
STAGE="$(mktemp -d)"
trap 'rm -r "$STAGE"' EXIT
cp -R web server "$STAGE/"
sed -i.bak "s/__VERSION__/$VERSION/g" "$STAGE/web/sw.js" "$STAGE/web/js/version.js"
find "$STAGE" -name '*.bak' -delete
echo "Deploying Inkwell $VERSION to $HOST"

ssh "$HOST" "mkdir -p $REMOTE_DIR"
rsync -az --delete "$STAGE/web" "$STAGE/server" "$HOST:$REMOTE_DIR/"

ssh "$HOST" PORT="$PORT" MODEL_PORT="$MODEL_PORT" bash -s <<'REMOTE'
set -euo pipefail
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/inkwell.service <<UNIT
[Unit]
Description=Inkwell notebook web app
After=network-online.target

[Service]
Environment=HOST=127.0.0.1
Environment=PORT=$PORT
ExecStart=$(command -v node) %h/inkwell/server/server.mjs
Restart=on-failure

[Install]
WantedBy=default.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now inkwell.service >/dev/null
systemctl --user restart inkwell.service
sleep 1
curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" && echo "Service running on 127.0.0.1:$PORT"

DNS="$(tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"].rstrip("."))')"
if tailscale serve --bg --https=443 "http://127.0.0.1:$PORT" >/dev/null 2>&1; then
  echo "Live (tailnet only): https://$DNS/"
  if curl -fsS -m 3 -o /dev/null "http://127.0.0.1:$MODEL_PORT/v1/models"; then
    tailscale serve --bg --https=443 --set-path=/v1 "http://127.0.0.1:$MODEL_PORT/v1" >/dev/null
    echo "Model server published: https://$DNS/v1  (use this as the Base URL in the app)"
  else
    echo "No model server on 127.0.0.1:$MODEL_PORT yet. Start vLLM there and re-run this script to publish it at https://$DNS/v1"
  fi
else
  echo
  echo "Tailscale needs permission. Run this once on the Spark, then re-run this script:"
  echo "  sudo tailscale set --operator=\$USER"
  echo "(or publish directly: sudo tailscale serve --bg --https=443 http://127.0.0.1:$PORT)"
fi
REMOTE
