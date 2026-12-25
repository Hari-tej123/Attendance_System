#!/bin/sh
# Backs up and restores the CampusAttend database. Runs in the backup container:
#   backup.sh schedule            a backup now and every night
#   backup.sh now                 one backup
#   backup.sh check [file]        restores a backup (default: the newest) beside the live data and counts its rows
#   backup.sh restore <file>      replaces the live data; the old data is kept as a second database
set -eu
umask 077
DB=campusattend
DIR=/backups

export PGOPTIONS='-c client_min_messages=warning'
run_sql() { psql -X -q -v ON_ERROR_STOP=1 -At -d "$1" -c "$2"; }

backup() {
  file="$DIR/$DB-$(date -u +%Y%m%d-%H%M%S).dump"
  rm -f "$DIR"/*.partial
  # A failed or unreadable dump never gets the final name, and old backups go only after a good one.
  pg_dump -Fc -d "$DB" -f "$file.partial" && pg_restore --list "$file.partial" > /dev/null || { echo "BACKUP FAILED" >&2; return 1; }
  mv "$file.partial" "$file"
  find "$DIR" -name "$DB-*.dump" -mtime "+$KEEP_DAYS" -delete
  echo "Backup saved: $(basename "$file") ($(du -h "$file" | cut -f1))"
}

# Loads a backup into a new database. Permissions are left out: the migrate service sets them.
load() {
  run_sql postgres "DROP DATABASE IF EXISTS $2 WITH (FORCE)"
  run_sql postgres "CREATE DATABASE $2"
  pg_restore --exit-on-error --no-owner --no-privileges -d "$2" "$DIR/$1"
}

counts() {
  run_sql "$1" "SELECT (SELECT count(*) FROM users) || ' users, ' || (SELECT count(*) FROM course_registrations) || ' registrations, '
    || (SELECT count(*) FROM attendance_records) || ' attendance records, ' || (SELECT count(*) FROM audit_logs) || ' audit entries'"
}

named() {
  name=$(basename "$1")
  [ -f "$DIR/$name" ] || { echo "No such backup: $name" >&2; exit 1; }
  echo "$name"
}

case "${1:-}" in
  schedule)
    while :; do
      if backup; then
        # Until 21:00 UTC, which is 02:30 in India.
        now=$(date +%s)
        sleep $(( (75600 - now % 86400 + 86400) % 86400 + 1 ))
      else
        sleep 600
      fi
    done ;;
  now) backup ;;
  check)
    file=$(named "${2:-$(ls "$DIR" | grep "^$DB-.*\.dump$" | sort | tail -n 1)}")
    if ! load "$file" "${DB}_check"; then
      run_sql postgres "DROP DATABASE IF EXISTS ${DB}_check"
      echo "BACKUP $file CANNOT BE RESTORED" >&2
      exit 1
    fi
    echo "Backup $file restores correctly: $(counts "${DB}_check")"
    echo "Live data now: $(counts "$DB")"
    run_sql postgres "DROP DATABASE ${DB}_check" ;;
  restore)
    file=$(named "${2:?give the name of a backup file}")
    users=$(run_sql postgres "SELECT count(*) FROM pg_stat_activity WHERE datname = '$DB' AND usename = 'campus_app'")
    [ "$users" = 0 ] || { echo "Stop the app first: docker compose stop app" >&2; exit 1; }
    load "$file" "${DB}_new"
    old="${DB}_before_$(date -u +%Y%m%d_%H%M%S)"
    run_sql postgres "ALTER DATABASE $DB RENAME TO $old"
    run_sql postgres "ALTER DATABASE ${DB}_new RENAME TO $DB"
    echo "Restored $file: $(counts "$DB")"
    echo "The previous data is still there as the database $old." ;;
  *) sed -n '2,6p' "$0"; exit 1 ;;
esac
