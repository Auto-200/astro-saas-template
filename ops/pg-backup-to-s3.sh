#!/usr/bin/env bash
# 每日备份脚本：从 Postgres 导出并 gzip，再上传到对象存储，默认只保留最近 7 份。

set -euo pipefail

if ! command -v aws >/dev/null 2>&1; then
  echo "缺少 aws 命令，请先安装 AWS CLI。"
  exit 1
fi

DB_SERVICE="${DB_SERVICE:-db}"
DB_NAME="${DB_NAME:-${POSTGRES_DB:-app}}"
DB_USER="${DB_USER:-${POSTGRES_USER:-postgres}}"
DB_PASSWORD="${DB_PASSWORD:-${POSTGRES_PASSWORD:-postgres}}"

S3_BUCKET="${S3_BUCKET:-}"
S3_PREFIX="${S3_PREFIX:-backups/postgres}"
S3_ENDPOINT="${S3_ENDPOINT:-}"
KEEP_BACKUPS="${KEEP_BACKUPS:-7}"

if [[ -z "$S3_BUCKET" ]]; then
  echo "缺少环境变量 S3_BUCKET"
  exit 1
fi

timestamp="$(date +%Y%m%d_%H%M%S)"
filename="pg_${DB_NAME}_${timestamp}.sql.gz"
tmp_file="$(mktemp "/tmp/${filename}.XXXXXX")"

cleanup() {
  rm -f "$tmp_file"
}
trap cleanup EXIT

echo "开始导出数据库：$DB_NAME"
docker compose exec -T "$DB_SERVICE" sh -lc \
  "PGPASSWORD='$DB_PASSWORD' pg_dump -U '$DB_USER' -d '$DB_NAME'" | gzip >"$tmp_file"

aws_s3() {
  if [[ -n "$S3_ENDPOINT" ]]; then
    aws --endpoint-url "$S3_ENDPOINT" "$@"
  else
    aws "$@"
  fi
}

object_key="${S3_PREFIX}/${filename}"

if ! aws_s3 s3api head-bucket --bucket "$S3_BUCKET" >/dev/null 2>&1; then
  echo "备份桶不存在，正在创建：$S3_BUCKET"
  aws_s3 s3api create-bucket --bucket "$S3_BUCKET" >/dev/null
fi

echo "上传备份到 s3://${S3_BUCKET}/${object_key}"
aws_s3 s3 cp "$tmp_file" "s3://${S3_BUCKET}/${object_key}"

echo "清理旧备份，保留最近 ${KEEP_BACKUPS} 份"
keys_text="$(aws_s3 s3api list-objects-v2 \
  --bucket "$S3_BUCKET" \
  --prefix "${S3_PREFIX}/" \
  --query "reverse(sort_by(Contents,&LastModified))[].Key" \
  --output text || true)"

if [[ -n "$keys_text" ]]; then
  read -r -a keys <<<"$keys_text"
  index=0
  for key in "${keys[@]}"; do
    if (( index >= KEEP_BACKUPS )); then
      echo "删除旧备份：$key"
      aws_s3 s3 rm "s3://${S3_BUCKET}/${key}" >/dev/null
    fi
    index=$((index + 1))
  done
fi

echo "备份完成：s3://${S3_BUCKET}/${object_key}"
