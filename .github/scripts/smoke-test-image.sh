#!/usr/bin/env bash
# Starts a built backend image the way production runs it (production settings, gunicorn,
# a separate Postgres) and checks that it migrates and answers its health probes.
#
#   .github/scripts/smoke-test-image.sh rms-web:ci
#
# Uses throwaway containers and a throwaway network, removed on exit. The secrets below
# are fake values that only exist for this test.
set -euo pipefail

IMAGE="${1:?usage: smoke-test-image.sh <image>}"
# CI sets POSTGRES_IMAGE to a Docker Hub mirror; locally the plain image is fine.
POSTGRES_IMAGE="${POSTGRES_IMAGE:-postgres:16-alpine}"
RUN="rms-smoke-$$"
NETWORK="$RUN-net"
DB="$RUN-db"
APP="$RUN-web"
DB_PASSWORD="smoke-test-database-password-0123456789"

cleanup() {
  docker rm -f "$APP" "$DB" >/dev/null 2>&1 || true
  docker network rm "$NETWORK" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$NETWORK" >/dev/null
docker run -d --name "$DB" --network "$NETWORK" --network-alias database \
  -e POSTGRES_DB=rms_smoke -e POSTGRES_USER=rms_smoke -e POSTGRES_PASSWORD="$DB_PASSWORD" \
  "$POSTGRES_IMAGE" >/dev/null

echo "Waiting for Postgres..."
for _ in $(seq 1 30); do
  docker exec "$DB" pg_isready -U rms_smoke -d rms_smoke >/dev/null 2>&1 && break
  sleep 1
done

# Production settings refuse local hosts and weak secrets, so give them realistic values.
ENV_ARGS=(
  -e DJANGO_SETTINGS_MODULE=config.settings.production
  -e DJANGO_DEBUG=false
  -e "DJANGO_SECRET_KEY=smoke-$(date +%s)-Abcdefghijklmnopqrstuvwxyz-0123456789-!@#%^&*()"
  -e DJANGO_ALLOWED_HOSTS=api.rms-smoke.example
  -e DB_ENGINE=django.db.backends.postgresql
  -e POSTGRES_DB=rms_smoke
  -e POSTGRES_USER=rms_smoke
  -e POSTGRES_PASSWORD="$DB_PASSWORD"
  -e POSTGRES_HOST=database
  -e POSTGRES_PORT=5432
  -e POSTGRES_SSLMODE=disable
)

echo "Applying migrations with the image..."
docker run --rm --network "$NETWORK" "${ENV_ARGS[@]}" "$IMAGE" python backend/manage.py migrate --noinput

echo "Starting the image..."
docker run -d --name "$APP" --network "$NETWORK" -p 127.0.0.1::8000 "${ENV_ARGS[@]}" "$IMAGE" >/dev/null
PORT="$(docker port "$APP" 8000/tcp | head -1 | sed 's/.*://')"

probe() {
  curl -fsS -H "Host: api.rms-smoke.example" "http://127.0.0.1:$PORT$1"
}

for _ in $(seq 1 30); do
  probe /health/live >/dev/null 2>&1 && break
  sleep 1
done

if probe /health/live && echo && probe /health/ready && echo; then
  echo "Smoke test passed: the image starts, migrates and reaches its database."
else
  echo "Smoke test failed. Container logs:" >&2
  docker logs "$APP" >&2 || true
  exit 1
fi
