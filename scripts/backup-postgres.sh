#!/usr/bin/env bash
set -euo pipefail

BACKUP_DIR="${BACKUP_LOCAL_DIR:-./backups}"
DB_URL="${DATABASE_URL:?DATABASE_URL is required}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
STAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
RAW_GZ="${BACKUP_DIR}/innov_maroc_pgdump_${STAMP}.sql.gz"
TMP_GZ="${RAW_GZ}.tmp"
ENC_PASS="${BACKUP_ENCRYPTION_KEY:-${ENCRYPTION_MASTER_KEY:-}}"

cleanup() {
  rm -f "${TMP_GZ}" "${TMP_GZ}.enc"
}
trap cleanup EXIT

mkdir -p "${BACKUP_DIR}"
umask 077

# Strip Prisma-specific ?schema=... parameter unsupported by libpq/pg_dump
PG_DUMP_URL="$(printf '%s' "${DB_URL}" | sed -E 's/([?&])schema=[^&]*&?/\1/g; s/[?&]$//')"

pg_dump --no-owner --no-privileges --dbname="${PG_DUMP_URL}" | gzip -9 > "${TMP_GZ}"

# Verify archive integrity and non-empty payload before encrypting/committing
gzip -t "${TMP_GZ}"
if [ ! -s "${TMP_GZ}" ]; then
  echo "ERROR: PostgreSQL backup archive is empty" >&2
  exit 1
fi

if [ -n "${ENC_PASS}" ]; then
  OUT_FILE="${RAW_GZ}.enc"
  export BACKUP_PASS="${ENC_PASS}"
  openssl enc -aes-256-cbc -pbkdf2 -iter 100000 -salt -in "${TMP_GZ}" -out "${TMP_GZ}.enc" -pass env:BACKUP_PASS
  unset BACKUP_PASS
  mv "${TMP_GZ}.enc" "${OUT_FILE}"
  rm -f "${TMP_GZ}"
else
  if [ "${NODE_ENV:-}" = "production" ]; then
    echo "ERROR: BACKUP_ENCRYPTION_KEY or ENCRYPTION_MASTER_KEY is required in production" >&2
    exit 1
  fi
  OUT_FILE="${RAW_GZ}"
  mv "${TMP_GZ}" "${OUT_FILE}"
fi

find "${BACKUP_DIR}" \( -name "innov_maroc_pgdump_*.sql.gz" -o -name "innov_maroc_pgdump_*.sql.gz.enc" \) -mtime +"${RETENTION_DAYS}" -delete

echo "PostgreSQL backup verified and written to ${OUT_FILE}"
