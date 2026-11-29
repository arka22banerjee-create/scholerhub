#!/usr/bin/env bash
set -euo pipefail

if [ $# -lt 1 ]; then
  echo "Usage: $0 <backup-dir> [target-db]" >&2
  exit 1
fi

BACKUP_DIR="$1"
TARGET_DB="${2:-${POSTGRES_DB:-scholarhub}}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-.env.prod}"
PG_USER="${POSTGRES_USER:-scholar}"

if [ ! -f "${BACKUP_DIR}/db.sql" ]; then
  echo "Missing ${BACKUP_DIR}/db.sql" >&2
  exit 1
fi

COMPOSE_ARGS=(-f "${COMPOSE_FILE}")
if [ -f "${ENV_FILE}" ]; then
  COMPOSE_ARGS+=(--env-file "${ENV_FILE}")
fi
if [ -n "${COMPOSE_PROJECT_NAME:-}" ]; then
  COMPOSE_ARGS+=(-p "${COMPOSE_PROJECT_NAME}")
fi

echo "Restoring PostgreSQL backup into database '${TARGET_DB}' ..."
docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
  psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d "${TARGET_DB}" < "${BACKUP_DIR}/db.sql"

if [ -f "${BACKUP_DIR}/storage.tar.gz" ]; then
  if [ -n "${RESTORE_STORAGE_DIR:-}" ]; then
    mkdir -p "${RESTORE_STORAGE_DIR}"
    tar -xzf "${BACKUP_DIR}/storage.tar.gz" -C "${RESTORE_STORAGE_DIR}"
    echo "Restored uploaded files to ${RESTORE_STORAGE_DIR}"
  elif docker compose "${COMPOSE_ARGS[@]}" ps -q api 2>/dev/null | grep -q .; then
    docker compose "${COMPOSE_ARGS[@]}" exec -T api tar -xzf - -C /app/storage < "${BACKUP_DIR}/storage.tar.gz"
    echo "Restored uploaded files to api:/app/storage"
  fi
fi

echo "Restore completed from ${BACKUP_DIR}"
