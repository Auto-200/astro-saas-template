#!/usr/bin/env bash
# 这个脚本用于“只跑一次”的数据库迁移，避免多实例重复执行。

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
DB_SERVICE="${DB_SERVICE:-db}"
DB_NAME="${DB_NAME:-${POSTGRES_DB:-app}}"
DB_USER="${DB_USER:-${POSTGRES_USER:-postgres}}"
MIGRATION_FILE="${MIGRATION_FILE:-$ROOT_DIR/packages/db/src/db/migrations/0000_init.sql}"

if [[ ! -f "$MIGRATION_FILE" ]]; then
  echo "找不到迁移文件：$MIGRATION_FILE"
  exit 1
fi

docker compose exec -T "$DB_SERVICE" psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 \
  -c "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, ran_at timestamptz NOT NULL DEFAULT now());"

already=$(docker compose exec -T "$DB_SERVICE" psql -U "$DB_USER" -d "$DB_NAME" -tAc \
  "SELECT 1 FROM schema_migrations WHERE name='0000_init.sql';")

if [[ "$already" == "1" ]]; then
  echo "迁移已经跑过了，跳过。"
  exit 0
fi

cat "$MIGRATION_FILE" | docker compose exec -T "$DB_SERVICE" psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1

docker compose exec -T "$DB_SERVICE" psql -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 \
  -c "INSERT INTO schema_migrations (name) VALUES ('0000_init.sql');"

echo "迁移完成。"
