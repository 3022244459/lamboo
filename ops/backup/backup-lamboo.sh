#!/usr/bin/env bash
set -Eeuo pipefail

umask 077
TOOL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ROOT_DIR="${LAMBOO_ROOT_DIR:-$TOOL_ROOT}"
ENV_FILE="${LAMBOO_ENV_FILE:-$ROOT_DIR/.env.server}"
COMPOSE_FILE="${LAMBOO_COMPOSE_FILE:-$ROOT_DIR/docker-compose.server.yml}"
PASSPHRASE_FILE="${LAMBOO_BACKUP_PASSPHRASE_FILE:-}"
OUTPUT_DIR="${LAMBOO_BACKUP_OUTPUT_DIR:-$ROOT_DIR/deploy-backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="${1:-$OUTPUT_DIR/lamboo-full-$STAMP.tar.gcm}"
STAGE="$(mktemp -d "${TMPDIR:-/tmp}/lamboo-backup.XXXXXX")"
PLAIN_BUNDLE="$STAGE/lamboo-full.tar"

cleanup() {
  rm -rf "$STAGE"
}
trap cleanup EXIT

if [[ -z "$PASSPHRASE_FILE" || ! -f "$PASSPHRASE_FILE" ]]; then
  echo "LAMBOO_BACKUP_PASSPHRASE_FILE must point to a root-readable passphrase file." >&2
  exit 2
fi
if [[ ! -f "$ENV_FILE" || ! -f "$COMPOSE_FILE" ]]; then
  echo "Server environment or compose file is missing." >&2
  exit 2
fi

mkdir -p "$OUTPUT_DIR" "$(dirname "$TARGET")"
compose=(docker compose --env-file "$ENV_FILE" -f "$COMPOSE_FILE")
run_archive_tool() {
  if command -v node >/dev/null 2>&1; then
    node "$TOOL_ROOT/scripts/encrypted-backup-archive.js" "$@"
    return
  fi
  local app_image
  app_image="${LAMBOO_BACKUP_NODE_IMAGE:-$("${compose[@]}" images -q app)}"
  if [[ -z "$app_image" ]]; then
    echo "No Node runtime or Compose app image is available for backup encryption." >&2
    exit 3
  fi
  docker run --rm --entrypoint node \
    -v "$TOOL_ROOT:$TOOL_ROOT:ro" \
    -v "$STAGE:$STAGE" \
    -v "$PASSPHRASE_FILE:$PASSPHRASE_FILE:ro" \
    -v "$(dirname "$TARGET"):$(dirname "$TARGET")" \
    "$app_image" "$TOOL_ROOT/scripts/encrypted-backup-archive.js" "$@"
}
"${compose[@]}" exec -T postgres pg_dump -U lamboo_cs -d lamboo_customer_service -Fc > "$STAGE/postgres.dump"

entries=()
for entry in data outputs uploads agent-output dist-desktop deploy .env.server docker-compose.server.yml Dockerfile package.json package-lock.json; do
  if [[ -e "$ROOT_DIR/$entry" ]]; then
    entries+=("$entry")
  fi
done
if [[ ${#entries[@]} -eq 0 ]]; then
  echo "No application files were found for backup." >&2
  exit 3
fi
tar -C "$ROOT_DIR" -cf "$STAGE/files.tar" "${entries[@]}"

commit="unknown"
if command -v git >/dev/null 2>&1 && git -C "$ROOT_DIR" rev-parse HEAD >/dev/null 2>&1; then
  commit="$(git -C "$ROOT_DIR" rev-parse HEAD)"
fi
printf '{"format":"lamboo-full-backup.v1","createdAt":"%s","gitCommit":"%s"}\n' \
  "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$commit" > "$STAGE/metadata.json"
(
  cd "$STAGE"
  sha256sum postgres.dump files.tar metadata.json > SHA256SUMS
  tar -cf "$PLAIN_BUNDLE" postgres.dump files.tar metadata.json SHA256SUMS
)

run_archive_tool encrypt "$PLAIN_BUNDLE" "$TARGET" "$PASSPHRASE_FILE"
chmod 600 "$TARGET"
printf '{"ok":true,"backup":"%s","encrypted":true,"format":"lamboo-full-backup.v1"}\n' "$TARGET"
