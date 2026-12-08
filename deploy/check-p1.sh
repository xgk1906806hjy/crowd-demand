#!/usr/bin/env bash
# v0.9 部署验证：确认「单形态需求」改造已真正落到库表、接口与页面
#   - 新列 budgetNote / commitmentAcceptedAt / commitmentVersion 存在
#   - 旧资金表与三模式列已删除
#   - 旧资金/投票接口全部下线
#   - 新流程入口（发布、应征、选定、看板、开发者资料）可用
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

assert_page() {
  local label="$1" path="$2" jar="$3" expect="${4:-200}"
  local code
  code=$(curl -s -m 20 -b "$jar" -o /dev/null -w '%{http_code}' "$BASE$path")
  if [ "$code" = "$expect" ]; then ok "$label（$path → $code）"; else bad "$label（$path → $code，期望 $expect）"; fi
}

assert_code() {
  local label="$1" resp="$2" want="$3"
  local code; code=$(code_of "$resp")
  if [ "$code" = "$want" ]; then ok "$label（HTTP $want）"; else
    bad "$label（期望 $want，实际 $code）"
  fi
}

RUN=$(date +%s | rev | cut -c1-8 | rev)
PHONE="136$RUN"
JAR="$TMP/p1.jar"

log "目标地址：$BASE"

# ---------- 1. 库表结构 ----------
NEW_COLS=$(psql_exec "SELECT count(*) FROM information_schema.columns WHERE table_name='Need' AND column_name IN ('budgetNote','commitmentAcceptedAt','commitmentVersion')" | tr -d '[:space:]')
[ "$NEW_COLS" = "3" ] && ok "Need 新列已就位（备注 + 承诺留痕 3 列）" || bad "Need 新列缺失：$NEW_COLS / 3"

OLD_COLS=$(psql_exec "SELECT count(*) FROM information_schema.columns WHERE table_name='Need' AND column_name IN ('mode','bountyAmount','bountyDeadline','voteThreshold','voteCount','targetAmount','pledgedAmount')" | tr -d '[:space:]')
[ "$OLD_COLS" = "0" ] && ok "Need 旧模式与金额列已删除" || bad "仍残留旧列：$OLD_COLS 个"

OLD_TABLES=$(psql_exec "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name IN ('Pledge','LedgerEntry','PaymentOrder','BountyEscrow','Vote','ProposalVote','Project','Milestone','Payout','Review')" | tr -d '[:space:]')
[ "$OLD_TABLES" = "0" ] && ok "资金/投票/项目/评价表已删除" || bad "仍残留旧表：$OLD_TABLES 张"

CLOSED_ENUM=$(psql_exec "SELECT count(*) FROM pg_enum e JOIN pg_type t ON t.oid=e.enumtypid WHERE t.typname='NeedStatus' AND e.enumlabel='CLOSED'" | tr -d '[:space:]')
[ "$CLOSED_ENUM" = "1" ] && ok "NeedStatus 已包含 CLOSED" || bad "NeedStatus 缺少 CLOSED"

HIST=$(psql_exec "SELECT count(*) FROM \"Need\" WHERE status IN ('PLEDGING','BIDDING','ACCEPTING','FAILED','REFUNDED')" | tr -d '[:space:]')
[ "${HIST:-0}" = "0" ] && ok "历史状态已归一（无遗留 PLEDGING/BIDDING/...）" || bad "仍有 $HIST 条历史状态未归一"

# ---------- 2. 注册并提权为运营 ----------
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

# ---------- 3. 页面 ----------
assert_page "需求广场可访问" /needs "$JAR"
assert_page "发布页可访问" /console/needs/new "$JAR"
assert_page "数据看板可访问" /admin/dashboard "$JAR"
assert_page "开发者审核页可访问" /admin/builders "$JAR"
assert_page "账本页已下线" /admin/ledger "$JAR" 404
assert_page "我的承诺页已下线" /console/pledges "$JAR" 404

resp=$(api "$JAR" GET /admin/dashboard)
body_of "$resp" | grep -q "需求流转漏斗" && ok "看板已切换为需求流转口径" || bad "看板缺少新漏斗"
body_of "$resp" | grep -q "付费承诺转化率" && bad "看板仍残留旧北极星指标" || ok "看板已移除旧资金指标"

# ---------- 4. 旧接口全部下线 ----------
assert_code "投票接口已下线" "$(api "$JAR" POST /api/needs/x/vote '{"action":"UP"}')" 404
assert_code "承诺接口已下线" "$(api "$JAR" POST /api/needs/x/pledges '{"amountYuan":"1"}')" 404
assert_code "承诺退出接口已下线" "$(api "$JAR" POST /api/pledges/x/withdraw '{}')" 404
assert_code "我的承诺接口已下线" "$(api "$JAR" GET /api/pledges/mine)" 404
assert_code "里程碑接口已下线" "$(api "$JAR" GET /api/projects/x/milestones)" 404
assert_code "评价接口已下线" "$(api "$JAR" POST /api/projects/x/reviews '{"rating":5}')" 404
assert_code "账本接口已下线" "$(api "$JAR" GET /api/admin/ledger)" 404
assert_code "到期结算接口已下线" "$(api "$JAR" POST /api/admin/needs/expire '{}')" 404

# ---------- 5. F24 开发者资料 ----------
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

resp=$(api "$JAR" POST /api/builder/profile '{"items":[{"title":"坏链接","url":"javascript:alert(1)"}]}')
[ "$(code_of "$resp")" != "200" ] && ok "非法协议链接被拒绝" || bad "非法协议链接未被拒绝"

# ---------- 6. 新流程接口鉴权 ----------
resp=$(api "$JAR" POST /api/needs '{"title":"x","description":"y"}')
case "$(code_of "$resp")" in
  400|403) ok "发布接口校验正常（HTTP $(code_of "$resp")）" ;;
  *) bad "发布接口异常（HTTP $(code_of "$resp")）" ;;
esac

resp=$(api "$TMP/none.jar" POST /api/needs/x/proposals '{"understanding":"x","spec":"y"}')
assert_code "应征接口未登录被拒" "$resp" 401

resp=$(api "$JAR" POST /api/needs/not-a-real-need/select-proposal '{"proposalId":"x"}')
case "$(code_of "$resp")" in
  403|404) ok "选定接口鉴权/校验正常（HTTP $(code_of "$resp")）" ;;
  *) bad "选定接口异常（HTTP $(code_of "$resp")）" ;;
esac

# ---------- 7. 榜单与列表口径 ----------
resp=$(api "$JAR" GET "/api/needs?sort=hot")
assert_code "应征最多榜可用" "$resp" 200
resp=$(api "$JAR" GET "/api/needs?sort=pledge")
assert_code "旧承诺榜参数被安全回退" "$resp" 200
body_of "$resp" | grep -q '"pledgedAmount"' && bad "列表仍返回 pledgedAmount" || ok "列表不再返回资金字段"

echo
if [ "$FAIL" -eq 0 ]; then
  printf '\033[1;32m[p1] 全部通过：%d 项检查\033[0m\n' "$PASS"
  exit 0
fi
printf '\033[1;31m[p1] 失败 %d 项，通过 %d 项\033[0m\n' "$FAIL" "$PASS"
exit 1
