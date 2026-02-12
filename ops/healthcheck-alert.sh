#!/usr/bin/env bash
# 最小告警脚本：定时检查 /health 和 /api/health，失败时推送 webhook。

set -euo pipefail

BASE_URL="${HEALTHCHECK_BASE_URL:-http://localhost:4321}"
WEB_HEALTH_PATH="${WEB_HEALTH_PATH:-/health}"
API_HEALTH_PATH="${API_HEALTH_PATH:-/api/health}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"

probe() {
  local url="$1"
  curl -sS -m 10 -o /tmp/healthcheck_body.$$ -w "%{http_code}" "$url" || echo "000"
}

web_url="${BASE_URL}${WEB_HEALTH_PATH}"
api_url="${BASE_URL}${API_HEALTH_PATH}"

web_status="$(probe "$web_url")"
api_status="$(probe "$api_url")"

is_failed="false"
if [[ "$web_status" -lt 200 || "$web_status" -ge 300 ]]; then
  is_failed="true"
fi
if [[ "$api_status" -lt 200 || "$api_status" -ge 300 ]]; then
  is_failed="true"
fi

if [[ "$is_failed" == "false" ]]; then
  echo "健康检查通过：web=${web_status}, api=${api_status}"
  exit 0
fi

message="健康检查失败 web=${web_status}(${web_url}) api=${api_status}(${api_url})"
echo "$message"

if [[ -n "$ALERT_WEBHOOK_URL" ]]; then
  payload="$(cat <<JSON
{"text":"${message}","timestamp":"$(date -u +%Y-%m-%dT%H:%M:%SZ)"}
JSON
)"
  curl -sS -m 10 -X POST "$ALERT_WEBHOOK_URL" \
    -H "content-type: application/json" \
    -d "$payload" >/dev/null || true
fi

exit 1
