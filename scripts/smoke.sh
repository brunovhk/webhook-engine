#!/usr/bin/env bash
# Starts the Docker Compose stack, delivers one event to a built-in sandbox
# receiver and checks the result. Used by CI and safe to run locally:
#   COMPOSE_PROJECT_NAME=webhook-smoke scripts/smoke.sh
# Secrets are generated here unless they are already set in the environment.
set -euo pipefail

: "${COMPOSE_PROJECT_NAME:=webhook-smoke}"
export COMPOSE_PROJECT_NAME
export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-$(openssl rand -hex 16)}"
export SECRET_ENCRYPTION_KEY="${SECRET_ENCRYPTION_KEY:-$(openssl rand -hex 32)}"
export DEMO_SESSION_SECRET="${DEMO_SESSION_SECRET:-$(openssl rand -hex 32)}"
export LIVE_DEMO_ENABLED=true

base=http://127.0.0.1:3000
json() { python3 -c "import json,sys; print(json.load(sys.stdin)$1)"; }

cleanup() {
  status=$?
  if [ "$status" -ne 0 ]; then
    echo "Smoke test failed, container logs follow:" >&2
    docker compose logs --no-color --tail=100 >&2 || true
  fi
  docker compose down -v --remove-orphans >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

docker compose up -d --build --wait

# Captured first: `grep -q` exiting early would break the pipe under pipefail.
health=$(curl -fsS "$base/health")
grep -q '"status":"ok"' <<<"$health"
echo "health: ok"

api_key=$(docker compose exec -T api node dist/cli/create-api-key.js --name smoke |
  sed -n 's/^API key.*: //p')
test -n "$api_key"

curl -fsS -X POST "$base/endpoints" \
  -H "X-API-Key: $api_key" -H 'Content-Type: application/json' \
  -d '{"url":"http://api:3000/sandbox/receiver/ok","eventTypes":["smoke.test"]}' >/dev/null

event_id=$(curl -fsS -X POST "$base/events" \
  -H "X-API-Key: $api_key" -H 'Content-Type: application/json' \
  -d '{"eventType":"smoke.test","payload":{"ok":true}}' | json "['id']")

for _ in $(seq 1 30); do
  attempts=$(curl -fsS "$base/events/$event_id/attempts" -H "X-API-Key: $api_key")
  status=$(echo "$attempts" | json "['event']['status']")
  if [ "$status" = DELIVERED ]; then
    echo "event $event_id: DELIVERED after $(echo "$attempts" | json "['attempts'].__len__()") attempt(s)"
    curl -fsS "$base/metrics/summary" -H "X-API-Key: $api_key" >/dev/null
    exit 0
  fi
  # FAILED and PARTIALLY_FAILED are final: waiting longer cannot help.
  if [ "$status" = FAILED ] || [ "$status" = PARTIALLY_FAILED ]; then
    break
  fi
  sleep 1
done

echo "event $event_id was not delivered, last status: $status" >&2
exit 1
