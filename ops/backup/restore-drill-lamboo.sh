#!/usr/bin/env bash
set -Eeuo pipefail

umask 077
TOOL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROOT_DIR="${LAMBOO_ROOT_DIR:-$TOOL_ROOT}"
ENV_FILE="${LAMBOO_ENV_FILE:-$ROOT_DIR/.env.server}"
COMPOSE_FILE="${LAMBOO_COMPOSE_FILE:-$ROOT_DIR/docker-compose.server.yml}"
PASSPHRASE_FILE="${LAMBOO_BACKUP_PASSPHRASE_FILE:-}"
BACKUP_FILE="${1:-}"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/lamboo-restore-drill.XXXXXX")"
DRILL_DB="lamboo_restore_drill_$(date -u +%Y%m%d%H%M%S)_$RANDOM"
CONTAINER_DUMP="/tmp/${DRILL_DB}.dump"
DATABASE_CREATED=0
POSTGRES_CONTAINER=""

compose=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")
run_archive_tool() {
  if command -v node >/dev/null 2>&1; then
    node "$TOOL_ROOT/scripts/encrypted-backup-archive.js" "$@"
    return
  fi
  local app_image
  app_image="${LAMBOO_BACKUP_NODE_IMAGE:-$("${compose[@]}" images -q app)}"
  if [[ -z "$app_image" ]]; then
    echo "No Node runtime or Compose app image is available for backup decryption." >&2
    exit 3
  fi
  docker run --rm --entrypoint node \
    -v "$TOOL_ROOT:$TOOL_ROOT:ro" \
    -v "$STAGE:$STAGE" \
    -v "$PASSPHRASE_FILE:$PASSPHRASE_FILE:ro" \
    -v "$(dirname "$BACKUP_FILE"):$(dirname "$BACKUP_FILE"):ro" \
    "$app_image" "$TOOL_ROOT/scripts/encrypted-backup-archive.js" "$@"
}
cleanup() {
  if [[ -n "$POSTGRES_CONTAINER" ]]; then
    docker exec "$POSTGRES_CONTAINER" rm -f "$CONTAINER_DUMP" >/dev/null 2>&1 || true
  fi
  if [[ "$DATABASE_CREATED" -eq 1 ]]; then
    "${compose[@]}" exec -T postgres dropdb -U lamboo_cs --if-exists --force "$DRILL_DB" >/dev/null 2>&1 || true
  fi
  rm -rf "$STAGE"
}
trap cleanup EXIT

if [[ -z "$BACKUP_FILE" || ! -f "$BACKUP_FILE" ]]; then
  echo "Usage: restore-drill-lamboo.sh <encrypted-backup.tar.gcm>" >&2
  exit 2
fi
if [[ -z "$PASSPHRASE_FILE" || ! -f "$PASSPHRASE_FILE" ]]; then
  echo "LAMBOO_BACKUP_PASSPHRASE_FILE must point to the backup passphrase file." >&2
  exit 2
fi

run_archive_tool decrypt "$BACKUP_FILE" "$STAGE/lamboo-full.tar" "$PASSPHRASE_FILE"
mkdir -p "$STAGE/package" "$STAGE/restored-files"
tar -xf "$STAGE/lamboo-full.tar" -C "$STAGE/package"
(
  cd "$STAGE/package"
  sha256sum -c SHA256SUMS
)
tar -xf "$STAGE/package/files.tar" -C "$STAGE/restored-files"
test -f "$STAGE/restored-files/docker-compose.server.yml"
test -f "$STAGE/restored-files/.env.server"

POSTGRES_CONTAINER="$("${compose[@]}" ps -q postgres)"
if [[ -z "$POSTGRES_CONTAINER" ]]; then
  echo "Postgres container is not running." >&2
  exit 3
fi
docker cp "$STAGE/package/postgres.dump" "$POSTGRES_CONTAINER:$CONTAINER_DUMP" >/dev/null
"${compose[@]}" exec -T postgres createdb -U lamboo_cs "$DRILL_DB"
DATABASE_CREATED=1
"${compose[@]}" exec -T postgres pg_restore -U lamboo_cs -d "$DRILL_DB" "$CONTAINER_DUMP"

table_count="$("${compose[@]}" exec -T postgres psql -U lamboo_cs -d "$DRILL_DB" -Atc \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public';")"
root_state_tables="$("${compose[@]}" exec -T postgres psql -U lamboo_cs -d "$DRILL_DB" -Atc \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE '%root_control_states';")"
workspace_tables="$("${compose[@]}" exec -T postgres psql -U lamboo_cs -d "$DRILL_DB" -Atc \
  "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_name LIKE '%account_workspaces';")"
if [[ "$table_count" -lt 1 || "$root_state_tables" -lt 1 || "$workspace_tables" -lt 1 ]]; then
  echo "Restored database is missing required workflow authority tables." >&2
  exit 4
fi

printf '{"ok":true,"database":"temporary","tables":%s,"rootControlTables":%s,"workspaceTables":%s,"filesVerified":true}\n' \
  "$table_count" "$root_state_tables" "$workspace_tables"
