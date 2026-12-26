#!/usr/bin/env bash
# Database dump + the API's own state (push keys, first-seen dates, event archive). Keeps the last 14 nightly and 10
# pre-deploy backups. Usage: ./backup.sh [label]   (cron runs it nightly, deploy.sh before each release)
set -euo pipefail
umask 077
cd "$(dirname "$0")"
LABEL="${1:-nightly}"
if [[ ! "$LABEL" =~ ^[A-Za-z0-9._-]+$ ]]; then
  echo "backup: invalid label '$LABEL'" >&2
  exit 1
fi
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups
chmod 700 backups
COMPOSE=(docker compose -f docker-compose.prod.yml)
if ! "${COMPOSE[@]}" ps --status running db | grep -q db; then
  echo "backup: database not running, nothing to save"
  exit 0
fi

SQL_OUT="backups/$STAMP-$LABEL.sql.gz"
APP_OUT="backups/$STAMP-$LABEL-appdata.tar.gz"
"${COMPOSE[@]}" exec -T db pg_dump -U mydex -d mydex --no-owner --exclude-table-data=sessions | gzip > "$SQL_OUT.tmp"
test -s "$SQL_OUT.tmp"
mv "$SQL_OUT.tmp" "$SQL_OUT"

"${COMPOSE[@]}" exec -T api sh -c 'cd /data && files=""; for f in vapid.json first-seen.json seen-species.json events-archive.json status.json; do [ -f "$f" ] && files="$files $f"; done; [ -n "$files" ] && tar -cz $files' \
  > "$APP_OUT.tmp" && test -s "$APP_OUT.tmp" && mv "$APP_OUT.tmp" "$APP_OUT" || rm -f "$APP_OUT.tmp"

# "|| true": no old backup yet is not an error.
prune() { { ls -1t backups/*-"$1".sql.gz 2>/dev/null || true; } | tail -n +"$(($2 + 1))" | while read -r f; do rm -f "$f" "${f%.sql.gz}-appdata.tar.gz"; done; }
prune nightly 14
{ ls -1t backups/*-pre-deploy-*.sql.gz 2>/dev/null || true; } | tail -n +11 | while read -r f; do rm -f "$f" "${f%.sql.gz}-appdata.tar.gz"; done
echo "backup: $SQL_OUT ($(du -h "$SQL_OUT" | cut -f1))"
