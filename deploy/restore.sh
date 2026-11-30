#!/bin/sh
# Restore a backup into the running database container.
# Usage (on the server, from the project folder):  sh deploy/restore.sh backups/daily/chsirs_2026-11-18_0200.dump
set -eu
FILE=${1:?Usage: restore.sh <path-to-.dump>}
echo "This will REPLACE the current CHSIRS database with $FILE. Type RESTORE to continue:"
read -r answer
[ "$answer" = "RESTORE" ] || { echo "Cancelled."; exit 1; }
docker compose stop api
docker compose exec -T db sh -c 'dropdb -U "$POSTGRES_USER" --if-exists "$POSTGRES_DB" && createdb -U "$POSTGRES_USER" "$POSTGRES_DB"'
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --no-owner' < "$FILE"
docker compose start api
echo "Restore complete."
