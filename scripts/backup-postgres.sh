#!/usr/bin/env sh
set -eu

BACKUP_DIR="${BACKUP_LOCAL_DIR:-./backups}"
DB_URL="${DATABASE_URL:?DATABASE_URL is required}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
OUT_FILE="${BACKUP_DIR}/innov_maroc_pgdump_${STAMP}.sql.gz"

mkdir -p "${BACKUP_DIR}"
pg_dump "${DB_URL}" | gzip -9 > "${OUT_FILE}"
find "${BACKUP_DIR}" -name "innov_maroc_pgdump_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "PostgreSQL backup written to ${OUT_FILE}"
