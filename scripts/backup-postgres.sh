#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_LOCAL_DIR:-./backups}"
DB_URL="${DATABASE_URL:?DATABASE_URL is required}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
OUT_FILE="${BACKUP_DIR}/innov_maroc_pgdump_${STAMP}.sql.gz"
TMP_FILE="${OUT_FILE}.tmp"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

mkdir -p "${BACKUP_DIR}"
umask 077

# Pass connection URI via environment (PGDATABASE) to avoid exposing credentials in process arguments
PGDATABASE="${DB_URL}" pg_dump --no-owner --no-privileges | gzip -9 > "${TMP_FILE}"

# Verify archive integrity and non-empty payload before committing and pruning older backups
gzip -t "${TMP_FILE}"
if [ ! -s "${TMP_FILE}" ]; then
  echo "ERROR: PostgreSQL backup archive is empty" >&2
  exit 1
fi

mv "${TMP_FILE}" "${OUT_FILE}"
find "${BACKUP_DIR}" -name "innov_maroc_pgdump_*.sql.gz" -mtime +"${RETENTION_DAYS}" -delete

echo "PostgreSQL backup verified and written to ${OUT_FILE}"
