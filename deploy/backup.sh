#!/bin/sh
# Nightly compressed pg_dump with daily + weekly retention.
#   backup.sh          -> run one backup now
#   backup.sh --loop   -> run daily at BACKUP_HOUR (used by the compose "backup" service)
set -eu
BACKUP_DIR=${BACKUP_DIR:-/backups}
KEEP_DAILY=${KEEP_DAILY:-14}
KEEP_WEEKLY=${KEEP_WEEKLY:-8}
BACKUP_HOUR=${BACKUP_HOUR:-2}
mkdir -p "$BACKUP_DIR/daily" "$BACKUP_DIR/weekly"

run_backup() {
  stamp=$(date +%Y-%m-%d_%H%M)
  file="$BACKUP_DIR/daily/chsirs_$stamp.dump"
  pg_dump --format=custom --compress=9 --no-owner --file="$file.partial" &&
    pg_restore --list "$file.partial" > /dev/null &&
    mv "$file.partial" "$file" || { rm -f "$file.partial"; return 1; }
  if [ "$(date +%u)" = "7" ]; then cp "$file" "$BACKUP_DIR/weekly/"; fi
  ls -1t "$BACKUP_DIR"/daily/*.dump 2>/dev/null | tail -n +$((KEEP_DAILY + 1)) | xargs -r rm -f
  ls -1t "$BACKUP_DIR"/weekly/*.dump 2>/dev/null | tail -n +$((KEEP_WEEKLY + 1)) | xargs -r rm -f
  echo "$(date -Iseconds) backup ok: $file ($(du -h "$file" | cut -f1))"
}

if [ "${1:-}" = "--loop" ]; then
  echo "Backup service started; daily at ${BACKUP_HOUR}:00 $(date +%Z)"
  while true; do
    if [ "$(date +%H)" = "$(printf '%02d' "$BACKUP_HOUR")" ]; then
      run_backup || echo "$(date -Iseconds) BACKUP FAILED"
      sleep 3700
    fi
    sleep 300
  done
else
  run_backup
fi
