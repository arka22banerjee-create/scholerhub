#!/usr/bin/env bash
set -euo pipefail

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.prod}"
PG_USER="${POSTGRES_USER:-scholar}"
PG_DB="${POSTGRES_DB:-scholarhub}"
TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
OUT_DIR="${1:-backups/${TIMESTAMP}}"

mkdir -p "${OUT_DIR}"

COMPOSE_ARGS=(-f "${COMPOSE_FILE}")
if [ -f "${ENV_FILE}" ]; then
  COMPOSE_ARGS+=(--env-file "${ENV_FILE}")
fi
if [ -n "${COMPOSE_PROJECT_NAME:-}" ]; then
  COMPOSE_ARGS+=(-p "${COMPOSE_PROJECT_NAME}")
fi

echo "Backing up PostgreSQL database '${PG_DB}' to ${OUT_DIR}/db.sql ..."
docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  pg_dump -U "${PG_USER}" -d "${PG_DB}" --no-owner --no-privileges > "${OUT_DIR}/db.sql"

if docker compose "${COMPOSE_ARGS[@]}" ps -q api 2>/dev/null | grep -q .; then
  echo "Backing up uploaded files from api:/app/storage to ${OUT_DIR}/storage.tar.gz ..."
  docker compose "${COMPOSE_ARGS[@]}" exec -T api tar -czf - -C /app/storage . > "${OUT_DIR}/storage.tar.gz"
elif [ -d "apps/api/storage" ]; then
  echo "Backing up local apps/api/storage to ${OUT_DIR}/storage.tar.gz ..."
  tar -czf "${OUT_DIR}/storage.tar.gz" -C apps/api/storage .
else
  echo "Warning: neither api container nor local apps/api/storage found; skipping file archive."
fi

echo "Backup written to ${OUT_DIR}"
