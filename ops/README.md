# Ops 脚本使用说明

## 1) 数据库每日备份（Postgres -> S3）

脚本：`ops/pg-backup-to-s3.sh`

必填环境变量：

- `S3_BUCKET`：对象存储桶名

可选环境变量（有默认值）：

- `S3_PREFIX`：默认 `backups/postgres`
- `S3_ENDPOINT`：自建 MinIO 或 R2 兼容地址（比如 `http://localhost:9000`）
- `KEEP_BACKUPS`：保留份数，默认 `7`
- `DB_SERVICE`：默认 `db`
- `DB_NAME`：默认 `app`
- `DB_USER`：默认 `postgres`
- `DB_PASSWORD`：默认 `postgres`

示例（手动执行）：

```bash
S3_BUCKET=app \
S3_ENDPOINT=http://localhost:9000 \
S3_PREFIX=backups/postgres \
KEEP_BACKUPS=7 \
./ops/pg-backup-to-s3.sh
```

## 2) 健康检查 + webhook 告警

脚本：`ops/healthcheck-alert.sh`

可选环境变量：

- `HEALTHCHECK_BASE_URL`：默认 `http://localhost:4321`
- `WEB_HEALTH_PATH`：默认 `/health`
- `API_HEALTH_PATH`：默认 `/api/health`
- `ALERT_WEBHOOK_URL`：可选，不填就只在终端报错

示例（手动执行）：

```bash
HEALTHCHECK_BASE_URL=http://localhost:4321 \
ALERT_WEBHOOK_URL=https://example.com/webhook \
./ops/healthcheck-alert.sh
```

## 3) 推荐 crontab（示例）

每天凌晨 2 点备份一次，每 5 分钟做一次健康检查：

```cron
0 2 * * * cd /path/to/astro-saas-template && S3_BUCKET=app S3_ENDPOINT=http://localhost:9000 ./ops/pg-backup-to-s3.sh >> /tmp/pg-backup.log 2>&1
*/5 * * * * cd /path/to/astro-saas-template && HEALTHCHECK_BASE_URL=http://localhost:4321 ALERT_WEBHOOK_URL=https://example.com/webhook ./ops/healthcheck-alert.sh >> /tmp/healthcheck.log 2>&1
```
