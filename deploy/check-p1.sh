#!/usr/bin/env bash
# P1 功能部署验证（F21-F27）：新表、新页面、新接口是否真正可用
#   与 smoke.sh 不同，这里不做完整业务链路，只验证本次发布新增的读侧与写侧入口。
#
# 用法（在部署机执行）：
#   ./deploy/check-p1.sh [http://127.0.0.1:8000]
set -uo pipefail

cd "$(dirname "$0")/.."
BASE="${1:-http://127.0.0.1:8000}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file deploy/.env.production"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0
log() { printf '\033[1;34m[p1]\033[0m %s\n' "$*"; }
ok()  { PASS=$((PASS + 1)); printf '\033[1;32m  ✓\033[0m %s\n' "$*"; }
bad() { FAIL=$((FAIL + 1)); printf '\033[1;31m  ✗\033[0m %s\n' "$*"; }

body_of() { printf '%s' "$1" | sed '$d'; }
code_of() { printf '%s' "$1" | tail -1; }

api() {
  local jar="$1" method="$2" path="$3" data="${4:-}"
  if [ -n "$data" ]; then
    curl -s -m 25 -b "$jar" -c "$jar" -X "$method" \
      -H 'content-type: application/json' -d "$data" "$BASE$path" -w '\n%{http_code}'
  else
    curl -s -m 25 -b "$jar" -c "$jar" -X "$method" "$BASE$path" -w '\n%{http_code}'
  fi
}

psql_exec() {
  $COMPOSE exec -T postgres psql \
    -U "$(grep -E '^POSTGRES_USER=' deploy/.env.production | cut -d= -f2- || echo crowd)" \
    -d "$(grep -E '^POSTGRES_DB=' deploy/.env.production | cut -d= -f2- || echo crowd_demand)" \
    -tAc "$1" 2>&1
}

mock_code() {
  local phone="$1" code=""
  for _ in $(seq 1 10); do
    code=$($COMPOSE logs --tail=150 app 2>/dev/null \
      | grep "\[MockSMS\] to=$phone" | tail -1 \
      | sed -n 's/.*code=\([0-9]\{6\}\).*/\1/p')
    [ -n "$code" ] && break
    sleep 1
  done
  printf '%s' "$code"
}

# 页面状态码断言（跟随登录态）
assert_page() {
  local label="$1" path="$2" jar="$3" expect="${4:-200}"
  local code
  code=$(curl -s -m 20 -b "$jar" -o /dev/null -w '%{http_code}' "$BASE$path")
  if [ "$code" = "$expect" ]; then ok "$label（$path → $code）"; else bad "$label（$path → $code，期望 $expect）"; fi
}

RUN=$(date +%s | rev | cut -c1-8 | rev)
PHONE="136$RUN"
JAR="$TMP/p1.jar"

log "目标地址：$BASE"

# ---------- 1. 注册并提权为运营 ----------
resp=$(api "$JAR" POST /api/auth/send-code "{\"phone\":\"$PHONE\"}")
[ "$(code_of "$resp")" = "200" ] && ok "发送验证码" || bad "发送验证码（HTTP $(code_of "$resp")）"

CODE=$(mock_code "$PHONE")
[ -n "$CODE" ] && ok "读取 Mock 验证码" || bad "读取 Mock 验证码"

resp=$(api "$JAR" POST /api/auth/verify "{\"phone\":\"$PHONE\",\"code\":\"$CODE\"}")
[ "$(code_of "$resp")" = "200" ] && ok "登录成功" || bad "登录（HTTP $(code_of "$resp")：$(body_of "$resp" | head -c 120)）"

resp=$(api "$JAR" GET /api/auth/me)
USER_ID=$(body_of "$resp" | sed -n 's/.*"id":"\([^"]*\)".*/\1/p' | head -1)
[ -n "$USER_ID" ] && ok "会话有效（$USER_ID）" || bad "会话无效"

psql_exec "UPDATE \"User\" SET roles = array_append(roles, 'OPERATOR') WHERE id = '$USER_ID' AND NOT ('OPERATOR' = ANY(roles))" >/dev/null 2>&1
ROLE=$(psql_exec "SELECT 'OPERATOR' = ANY(roles) FROM \"User\" WHERE id = '$USER_ID'" | tr -d '[:space:]')
[ "$ROLE" = "t" ] && ok "已提权为运营" || bad "提权失败（$ROLE）"

# ---------- 2. F27 数据看板 ----------
assert_page "数据看板可访问" /admin/dashboard "$JAR"
resp=$(api "$JAR" GET /admin/dashboard)
body_of "$resp" | grep -q "付费承诺转化率" && ok "看板渲染出北极星指标" || bad "看板缺少北极星指标"

# ---------- 3. F24 开发者资料与审核 ----------
assert_page "开发者审核页可访问" /admin/builders "$JAR"
resp=$(api "$JAR" GET /api/builder/profile)
[ "$(code_of "$resp")" = "200" ] && ok "读取我的开发者资料" || bad "读取开发者资料（HTTP $(code_of "$resp")）"

resp=$(api "$JAR" POST /api/builder/profile '{
  "headline":"部署验证用资料",
  "bio":"这是一条由 check-p1.sh 写入的开发者资料，用于验证 F24 落库与审核链路。",
  "skills":["TypeScript","Next.js"],
  "items":[{"title":"示例作品","url":"https://example.com","description":"部署验证"}]
}')
[ "$(code_of "$resp")" = "200" ] && ok "保存开发者资料" || bad "保存开发者资料（HTTP $(code_of "$resp")：$(body_of "$resp" | head -c 160)）"

STATUS=$(psql_exec "SELECT \"verifiedStatus\" FROM \"BuilderProfile\" WHERE \"userId\" = '$USER_ID'" | tr -d '[:space:]')
[ "$STATUS" = "PENDING" ] && ok "资料进入待审核（PENDING）" || bad "资料状态异常：${STATUS:-空}"

ITEMS=$(psql_exec "SELECT count(*) FROM \"PortfolioItem\" i JOIN \"BuilderProfile\" p ON p.id = i.\"profileId\" WHERE p.\"userId\" = '$USER_ID'" | tr -d '[:space:]')
[ "$ITEMS" = "1" ] && ok "作品集已落库（1 条）" || bad "作品集条数异常：${ITEMS:-0}"

# 非法链接必须被拒
resp=$(api "$JAR" POST /api/builder/profile '{"items":[{"title":"坏链接","url":"javascript:alert(1)"}]}')
[ "$(code_of "$resp")" != "200" ] && ok "非法协议链接被拒绝" || bad "非法协议链接未被拒绝"

# ---------- 4. F26 评价接口存在且鉴权正确 ----------
resp=$(api "$JAR" POST /api/projects/not-a-real-project/reviews '{"rating":5,"comment":"x"}')
code=$(code_of "$resp")
case "$code" in
  400|403|404) ok "评价接口鉴权/校验正常（HTTP $code）" ;;
  *) bad "评价接口异常（HTTP $code：$(body_of "$resp" | head -c 120)）" ;;
esac

# ---------- 5. F23 退出承诺接口存在 ----------
resp=$(api "$JAR" POST /api/pledges/not-a-real-pledge/withdraw '{}')
code=$(code_of "$resp")
case "$code" in
  403|404) ok "退出承诺接口鉴权正常（HTTP $code）" ;;
  *) bad "退出承诺接口异常（HTTP $code：$(body_of "$resp" | head -c 120)）" ;;
esac

# ---------- 6. F22 反刷票闸门（冷却期按 env 配置） ----------
resp=$(api "$JAR" GET /api/needs)
NEED_ID=$(body_of "$resp" | sed -n 's/.*"items":\[{"id":"\([^"]*\)".*/\1/p' | head -1)
if [ -n "$NEED_ID" ]; then
  resp=$(api "$JAR" POST "/api/needs/$NEED_ID/vote" '{"action":"UP"}')
  body_of "$resp" | grep -q "注册时间过短" \
    && ok "新账号投票冷却生效（VOTE_MIN_ACCOUNT_AGE_SEC）" \
    || log "投票未触发冷却（可能该需求不可投票或冷却已过，非失败项）"
else
  log "跳过投票闸门检查（列表无需求）"
fi

echo
if [ "$FAIL" -eq 0 ]; then
  printf '\033[1;32m[p1] 全部通过：%d 项检查\033[0m\n' "$PASS"
  exit 0
fi
printf '\033[1;31m[p1] 失败 %d 项，通过 %d 项\033[0m\n' "$FAIL" "$PASS"
exit 1
