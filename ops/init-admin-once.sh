#!/usr/bin/env bash
# 这个脚本用于一次性初始化管理员账号，重复执行会自动跳过。

set -euo pipefail

if [[ -z "${INIT_ADMIN_EMAIL:-}" ]]; then
  echo "缺少环境变量 INIT_ADMIN_EMAIL"
  exit 1
fi

if [[ -z "${INIT_ADMIN_PASSWORD:-}" ]]; then
  echo "缺少环境变量 INIT_ADMIN_PASSWORD"
  exit 1
fi

docker compose run --rm \
  -e DATABASE_URL=postgres://postgres:postgres@db:5432/app \
  -e INIT_ADMIN_EMAIL="$INIT_ADMIN_EMAIL" \
  -e INIT_ADMIN_PASSWORD="$INIT_ADMIN_PASSWORD" \
  api bun src/cli/init-admin.ts
