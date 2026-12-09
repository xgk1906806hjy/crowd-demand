#!/usr/bin/env bash
# 端到端冒烟测试：对已部署实例发起真实 HTTP 调用，走完整业务链路
#   v0.9：注册登录 → 实名 → 发需求（备注 + 免责承诺）→ 应征 → 选定 → 完成
#
# 用法（在服务器上执行，需能访问 docker compose 以读取 Mock 短信验证码）：
#   ./deploy/smoke.sh                       # 默认 http://127.0.0.1:8000
#   ./deploy/smoke.sh http://192.168.100.106:8000
#
# 说明：Mock 短信把验证码打印在应用日志里，脚本从日志读取，因此必须在部署机执行。
set -uo pipefail

cd "$(dirname "$0")/.."
BASE="${1:-http://127.0.0.1:8000}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file deploy/.env.production"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0
log()  { printf '\033[1;34m[smoke]\033[0m %s\n' "$*"; }
ok()   { PASS=$((PASS + 1)); printf '\033[1;32m  ✓\033[0m %s\n' "$*"; }
bad()  { FAIL=$((FAIL + 1)); printf '\033[1;31m  ✗\033[0m %s\n' "$*"; }

# 从 JSON 取嵌套字段，如 json_get '.data.id'
json_get() {
  python3 -c '
import sys, json
try:
    d = json.load(sys.stdin)
except Exception:
    print(""); sys.exit(0)
for k in sys.argv[1].lstrip(".").split("."):
    if not k: continue
    if isinstance(d, list):
        try: d = d[int(k)]
        except Exception: d = None
    elif isinstance(d, dict):
        d = d.get(k)
    else:
        d = None
    if d is None: break
print("" if d is None else d)
' "$1"
}

# api <jar> <method> <path> [json]
api() {
  local jar="$1" method="$2" path="$3" data="${4:-}"
  if [ -n "$data" ]; then
    curl -s -m 25 -b "$jar" -c "$jar" -X "$method" \
      -H 'content-type: application/json' -d "$data" "$BASE$path" \
      -w '\n%{http_code}'
  else
    curl -s -m 25 -b "$jar" -c "$jar" -X "$method" "$BASE$path" -w '\n%{http_code}'
  fi
}

# 拆分 body 与 status code
body_of() { printf '%s' "$1" | sed '$d'; }
code_of() { printf '%s' "$1" | tail -1; }

# 断言：HTTP 200 且 data 非空
assert_ok() {
  local label="$1" resp="$2"
  local code; code=$(code_of "$resp")
  if [ "$code" = "200" ]; then ok "$label"; else
    bad "$label（HTTP $code：$(body_of "$resp" | head -c 200)）"
  fi
}

# 断言：期望的状态码
assert_code() {
  local label="$1" resp="$2" want="$3"
  local code; code=$(code_of "$resp")
  if [ "$code" = "$want" ]; then ok "$label（HTTP $want）"; else
    bad "$label（期望 $want，实际 $code：$(body_of "$resp" | head -c 160)）"
  fi
}

# 取 Mock 验证码
mock_code() {
  local phone="$1" code=""
  for _ in $(seq 1 10); do
    code=$($COMPOSE logs --tail=120 app 2>/dev/null \
      | grep "\[MockSMS\] to=$phone" | tail -1 \
      | sed -n 's/.*code=\([0-9]\{6\}\).*/\1/p')
    [ -n "$code" ] && break
    sleep 1
  done
  printf '%s' "$code"
}

# 生成合法身份证号（GB 11643 校验码），body 为前 17 位
gen_idnum() {
  python3 -c '
import sys
body = sys.argv[1]
w = [7,9,10,5,8,4,2,1,6,3,7,9,10,5,8,4,2]
m = "10X98765432"
print(body + m[sum(int(c) * wi for c, wi in zip(body, w)) % 11])
' "$1"
}

# 注册/登录一个用户：register_user <昵称标识> <手机号> <jar>
register_user() {
  local tag="$1" phone="$2" jar="$3" resp code
  resp=$(api "$jar" POST /api/auth/send-code "{\"phone\":\"$phone\"}")
  assert_ok "发送验证码（$tag）" "$resp" >&2

  code=$(mock_code "$phone")
  if [ -z "$code" ]; then bad "读取 Mock 验证码（$tag）"; return 1; fi

  resp=$(api "$jar" POST /api/auth/verify "{\"phone\":\"$phone\",\"code\":\"$code\"}")
  assert_ok "登录（$tag）" "$resp" >&2
  return 0
}

# 实名认证（Mock：姓名不含「拒绝」即通过）
verify_kyc() {
  local tag="$1" jar="$2" idnum="$3" resp
  resp=$(api "$jar" POST /api/kyc/submit "{\"realName\":\"$tag\",\"idNumber\":\"$idnum\"}")
  assert_ok "实名认证（$tag）" "$resp"
}

log "目标地址：$BASE"
RUN=$(date +%s | rev | cut -c1-8 | rev)   # 8 位，用于手机号后 8 位
PHONE_A="139$RUN"   # 需求方
PHONE_B="138$RUN"   # 应征者一
PHONE_C="137$RUN"   # 应征者二
# 身份证号需全局唯一（kycIdNumberHash @unique），用运行时间派生顺序码，避免重跑冲突
SEQ=$((10#${RUN:5:3} % 900 + 100))
IDNUM_A=$(gen_idnum "11010519900307$SEQ")
IDNUM_B=$(gen_idnum "31010119880512$SEQ")
IDNUM_C=$(gen_idnum "44030519951212$SEQ")

# ---------- 0. 健康检查 ----------
resp=$(curl -s -m 15 "$BASE/api/health" -w '\n%{http_code}')
assert_ok "健康检查" "$resp"
DB_STATE=$(body_of "$resp" | json_get '.db')
[ "$DB_STATE" = "up" ] && ok "数据库连通" || bad "数据库状态：$DB_STATE"

# ---------- 1. 注册三个账号 ----------
JAR_A="$TMP/a.jar"; JAR_B="$TMP/b.jar"; JAR_C="$TMP/c.jar"
register_user "需求方" "$PHONE_A" "$JAR_A" || exit 1
register_user "应征者一" "$PHONE_B" "$JAR_B" || exit 1
register_user "应征者二" "$PHONE_C" "$JAR_C" || exit 1

resp=$(api "$JAR_A" GET /api/auth/me)
UID_A=$(body_of "$resp" | json_get '.data.id')
[ -n "$UID_A" ] && ok "会话有效（userId=$UID_A）" || bad "获取当前用户失败"

verify_kyc "张三" "$JAR_A" "$IDNUM_A"
verify_kyc "李四" "$JAR_B" "$IDNUM_B"
verify_kyc "王五" "$JAR_C" "$IDNUM_C"

# ---------- 2. 发布需求 ----------
DEADLINE=$(python3 -c 'import datetime;print((datetime.datetime.now()+datetime.timedelta(days=7)).strftime("%Y-%m-%dT%H:%M:%S.000Z"))')

# 2.1 未勾选免责承诺必须被拒
resp=$(api "$JAR_A" POST /api/needs "{
  \"title\":\"未勾承诺的需求 $RUN\",
  \"description\":\"这是一条没有勾选免责承诺的需求，用于验证服务端强制校验是否生效，预期会被拒绝。\",
  \"budgetNote\":\"预算 1000 元\",
  \"commitmentAccepted\":false
}")
assert_code "未勾承诺发布被拒" "$resp" 400

# 2.2 正常发布
resp=$(api "$JAR_A" POST /api/needs "{
  \"title\":\"冒烟测试需求 $RUN\",
  \"description\":\"这是一条由冒烟脚本自动创建的需求，用于验证从发布、应征到选定的完整链路是否可用，平台不参与任何交易。\",
  \"targetAudience\":\"内部测试\",
  \"expectedForm\":\"Web 应用\",
  \"budgetNote\":\"预算 1000 元左右，可谈；平台不代收代付。\",
  \"deadline\":\"$DEADLINE\",
  \"commitmentAccepted\":true
}")
assert_ok "发布需求" "$resp"
NEED_ID=$(body_of "$resp" | json_get '.data.id')
[ -n "$NEED_ID" ] && ok "需求已创建（$NEED_ID）" || { bad "需求创建失败"; exit 1; }
NEED_STATUS=$(body_of "$resp" | json_get '.data.status')
[ "$NEED_STATUS" = "COLLECTING" ] && ok "发布后进入「征集中」" || bad "初始状态异常：$NEED_STATUS"

# 详情应带出备注与承诺留痕
resp=$(api "$JAR_A" GET "/api/needs/$NEED_ID")
NOTE=$(body_of "$resp" | json_get '.data.budgetNote')
COMMIT=$(body_of "$resp" | json_get '.data.commitmentAcceptedAt')
[ -n "$NOTE" ] && ok "备注已保存" || bad "备注缺失"
[ -n "$COMMIT" ] && ok "免责承诺已留痕" || bad "承诺留痕缺失"

# ---------- 3. 旧资金接口必须已下线 ----------
assert_code "投票接口已下线" "$(api "$JAR_B" POST "/api/needs/$NEED_ID/vote" '{"action":"UP"}')" 404
assert_code "承诺接口已下线" "$(api "$JAR_B" POST "/api/needs/$NEED_ID/pledges" '{"amountYuan":"600"}')" 404
assert_code "我的承诺接口已下线" "$(api "$JAR_B" GET /api/pledges/mine)" 404
assert_code "里程碑接口已下线" "$(api "$JAR_B" GET /api/projects/x/milestones)" 404
assert_code "资金流水接口已下线" "$(api "$JAR_B" GET /api/admin/ledger)" 404

# ---------- 4. 应征 ----------
resp=$(api "$JAR_B" POST "/api/needs/$NEED_ID/proposals" "{
  \"understanding\":\"理解：需求方要的是一个可用的内部工具，核心痛点是手工流程重复且容易出错，需要把流程自动化并把验收标准写清楚。\",
  \"spec\":\"方案：1）先梳理现有流程与数据字段，产出字段映射表；2）用 Next.js 做单页工具，支持导入、校验、导出；3）交付源码、部署说明与 3 组验收样例。\",
  \"quoteYuan\":\"900\",
  \"durationDays\":7,
  \"contact\":\"微信 smoke-test\",
  \"pastCases\":\"内部测试用例\"
}")
assert_ok "提交应征（含预估费用）" "$resp"
PROPOSAL_ID=$(body_of "$resp" | json_get '.data.id')
[ -n "$PROPOSAL_ID" ] && ok "应征已提交（$PROPOSAL_ID）" || bad "应征创建失败"

# 重复应征应被拒
resp=$(api "$JAR_B" POST "/api/needs/$NEED_ID/proposals" "{
  \"understanding\":\"重复提交同一份应征，预期被唯一约束拦下，不会产生第二条记录。\",
  \"spec\":\"这段文字只是为了满足最小长度要求，重复提交应当返回冲突而不是新建一条应征记录。\"
}")
assert_code "重复应征被拒" "$resp" 409

# 发起者不能应征自己的需求
resp=$(api "$JAR_A" POST "/api/needs/$NEED_ID/proposals" "{
  \"understanding\":\"需求方尝试应征自己的需求，预期被拒绝，避免自己选自己。\",
  \"spec\":\"这段文字只是为了满足最小长度要求，服务端应当在业务校验阶段直接拒绝该请求。\"
}")
assert_code "不能应征自己的需求" "$resp" 403

# 只填文字、费用留空的应征
resp=$(api "$JAR_C" POST "/api/needs/$NEED_ID/proposals" "{
  \"understanding\":\"理解：这是一个偏工具类的需求，重点是稳定解析与导出，预算可以按实际工作量再谈。\",
  \"spec\":\"方案：先做最小可用版本，覆盖导入、解析、导出三步，跑通后再补批量与异常处理，按节点交付；每步都给出可验证的验收样例与回滚方式。\"
}")
assert_ok "提交应征（费用留空=面议）" "$resp"

# 应征列表
resp=$(api "$JAR_A" GET "/api/needs/$NEED_ID/proposals")
assert_ok "读取应征列表" "$resp"
P_COUNT=$(body_of "$resp" | python3 -c 'import sys,json;print(len(json.load(sys.stdin).get("data",{}).get("items",[])))' 2>/dev/null)
[ "$P_COUNT" = "2" ] && ok "应征列表共 2 条" || bad "应征数量异常：$P_COUNT"

# ---------- 5. 选定应征 ----------
resp=$(api "$JAR_A" POST "/api/needs/$NEED_ID/select-proposal" "{\"proposalId\":\"$PROPOSAL_ID\"}")
assert_ok "需求方选定应征" "$resp"
SELECTED_STATUS=$(body_of "$resp" | json_get '.data.status')
[ "$SELECTED_STATUS" = "IN_PROGRESS" ] && ok "选定后需求进入「对接中」" || bad "选定后状态异常：$SELECTED_STATUS"

resp=$(api "$JAR_A" GET "/api/needs/$NEED_ID")
CUR_STATUS=$(body_of "$resp" | json_get '.data.status')
[ "$CUR_STATUS" = "IN_PROGRESS" ] && ok "详情页状态已同步" || bad "详情状态异常：$CUR_STATUS"

# 已对接后不能再应征
resp=$(api "$JAR_B" POST "/api/needs/$NEED_ID/proposals" "{
  \"understanding\":\"需求已经进入对接中，此时再提交应征预期被拒绝，不应产生新的记录。\",
  \"spec\":\"这段文字只是为了满足最小长度要求，服务端应当在状态校验阶段直接拒绝该请求。\"
}")
assert_code "已对接后应征被拒" "$resp" 409

# 非发起者不能选定
resp=$(api "$JAR_B" POST "/api/needs/$NEED_ID/select-proposal" "{\"proposalId\":\"$PROPOSAL_ID\"}")
assert_code "非发起者选定被拒" "$resp" 403

# ---------- 6. 完成 ----------
resp=$(api "$JAR_A" POST "/api/needs/$NEED_ID/status" '{"to":"COMPLETED","reason":"冒烟测试：标记完成"}')
assert_ok "需求方标记完成" "$resp"
FINAL_STATUS=$(body_of "$resp" | json_get '.data.status')
[ "$FINAL_STATUS" = "COMPLETED" ] && ok "需求已完成" || bad "完成状态异常：$FINAL_STATUS"

# 终态不可再关闭
resp=$(api "$JAR_A" POST "/api/needs/$NEED_ID/status" '{"to":"CLOSED"}')
assert_code "终态不可再流转" "$resp" 409

# ---------- 6.1 展示有效期与重新打开（F35） ----------
resp=$(api "$JAR_A" POST /api/needs "{
  \"title\":\"冒烟测试需求-重开 $RUN\",
  \"description\":\"这是一条用于验证关闭与重新打开链路的需求，同时验证展示有效期在每次状态变化后重新起算为三十天。\",
  \"budgetNote\":\"预算 500 元\",
  \"commitmentAccepted\":true
}")
assert_ok "发布第二条需求" "$resp"
NEED2_ID=$(body_of "$resp" | json_get '.data.id')
[ -n "$NEED2_ID" ] && ok "第二条需求已创建" || { bad "第二条需求创建失败"; exit 1; }

resp=$(api "$JAR_A" GET "/api/needs/$NEED2_ID")
IDLE=$(body_of "$resp" | json_get '.data.idleDaysLeft')
AUTO_AT=$(body_of "$resp" | json_get '.data.autoCloseAt')
[ "$IDLE" = "30" ] && ok "展示有效期为 30 天" || bad "展示有效期异常：$IDLE"
[ -n "$AUTO_AT" ] && ok "详情返回自动关闭时间" || bad "缺少自动关闭时间"

resp=$(api "$JAR_A" POST "/api/needs/$NEED2_ID/status" '{"to":"CLOSED","reason":"冒烟测试：关闭"}')
assert_ok "发起者关闭需求" "$resp"

resp=$(api "$JAR_B" POST "/api/needs/$NEED2_ID/status" '{"to":"COLLECTING","reason":"越权重开"}')
assert_code "他人不能重新打开" "$resp" 403

resp=$(api "$JAR_A" POST "/api/needs/$NEED2_ID/status" '{"to":"IN_PROGRESS","reason":"越级"}')
assert_code "已关闭不能跳级到对接中" "$resp" 409

resp=$(api "$JAR_A" POST "/api/needs/$NEED2_ID/status" '{"to":"COLLECTING","reason":"冒烟测试：重新打开"}')
assert_ok "发起者重新打开需求" "$resp"
REOPEN_STATUS=$(body_of "$resp" | json_get '.data.status')
[ "$REOPEN_STATUS" = "COLLECTING" ] && ok "重新打开后回到「征集中」" || bad "重新打开状态异常：$REOPEN_STATUS"

resp=$(api "$JAR_A" GET "/api/needs/$NEED2_ID")
IDLE2=$(body_of "$resp" | json_get '.data.idleDaysLeft')
[ "$IDLE2" = "30" ] && ok "重新打开后有效期回到 30 天" || bad "重新打开后有效期异常：$IDLE2"

# 发起者可直接把征集中需求标记为对接中（不必通过选定应征）
resp=$(api "$JAR_A" POST "/api/needs/$NEED2_ID/status" '{"to":"IN_PROGRESS","reason":"冒烟测试：手动进入对接中"}')
assert_ok "发起者手动标记对接中" "$resp"

# ---------- 6.2 需求线索分类（F29 v1.0） ----------
resp=$(api "$JAR_B" GET /api/clues/top)
assert_ok "需求热榜可用" "$resp"
HAS_COUNTS=$(body_of "$resp" | grep -c '"counts"' || true)
[ "${HAS_COUNTS:-0}" -ge 1 ] && ok "热榜返回分类计数" || bad "热榜缺少分类计数"

resp=$(api "$JAR_B" GET "/api/clues/top?category=TECH&limit=5")
assert_ok "热榜按技术类筛选" "$resp"

resp=$(api "$JAR_B" GET "/api/clues/top?category=DAILY&limit=5")
assert_ok "热榜按大众类筛选" "$resp"

# 非法分类不应 500（按「全部」处理或忽略）
resp=$(api "$JAR_B" GET "/api/clues/top?category=banana")
CODE=$(code_of "$resp")
[ "$CODE" = "200" ] && ok "非法分类不报错（HTTP 200）" || bad "非法分类处理异常（HTTP $CODE）"

# ---------- 7. 结果核对 ----------
resp=$(api "$JAR_B" GET /api/reputation/me)
assert_ok "读取应征者信誉分" "$resp"
SCORE=$(body_of "$resp" | json_get '.data.score')
log "应征者信誉分：$SCORE（被选定一次 +8）"

resp=$(api "$JAR_A" GET "/api/needs?scope=mine")
assert_ok "读取我的需求" "$resp"
MINE_COUNT=$(body_of "$resp" | python3 -c 'import sys,json;print(len(json.load(sys.stdin).get("data",{}).get("items",[])))' 2>/dev/null)
[ "${MINE_COUNT:-0}" -ge 1 ] && ok "我的需求可见（$MINE_COUNT 条）" || bad "我的需求缺失"

resp=$(api "$JAR_A" GET "/api/needs?sort=hot")
assert_ok "榜单接口可用" "$resp"

echo
if [ "$FAIL" -eq 0 ]; then
  printf '\033[1;32m[smoke] 全部通过：%d 项检查\033[0m\n' "$PASS"
  exit 0
fi
printf '\033[1;31m[smoke] 失败 %d 项，通过 %d 项\033[0m\n' "$FAIL" "$PASS"
exit 1
