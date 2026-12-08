#!/usr/bin/env bash
# 一键部署脚本（在服务器上执行）
# 用法：
#   ./deploy/deploy.sh            # 构建并启动
#   ./deploy/deploy.sh logs       # 查看日志
#   ./deploy/deploy.sh restart    # 重启应用
#   ./deploy/deploy.sh down       # 停止全部服务
#   ./deploy/deploy.sh status     # 查看状态
set -euo pipefail

cd "$(dirname "$0")/.."
COMPOSE="docker compose -f docker-compose.prod.yml --env-file deploy/.env.production"

log()  { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
fail() { printf '\033[1;31m[deploy]\033[0m %s\n' "$*" >&2; exit 1; }

check_prereq() {
  command -v docker >/dev/null 2>&1 || fail "未安装 Docker"
  docker info >/dev/null 2>&1 || fail "Docker 守护进程未运行（尝试 systemctl start docker）"
  docker compose version >/dev/null 2>&1 || fail "未安装 docker compose 插件"
  [ -f deploy/.env.production ] || fail "缺少 deploy/.env.production（复制 deploy/.env.production.example 并修改）"

  # 校验占位符是否仍未替换
  if grep -q "CHANGE_ME" deploy/.env.production; then
    fail "deploy/.env.production 仍包含 CHANGE_ME 占位符，请先修改密码与 AUTH_SECRET"
  fi

  local secret
  secret=$(grep -E '^AUTH_SECRET=' deploy/.env.production | cut -d= -f2-)
  [ ${#secret} -ge 32 ] || fail "AUTH_SECRET 长度需至少 32 字符（openssl rand -base64 48）"

  local cron
  cron=$(grep -E '^CRON_SECRET=' deploy/.env.production | cut -d= -f2- || true)
  [ ${#cron} -ge 16 ] || fail "CRON_SECRET 长度需至少 16 字符（openssl rand -hex 24）"

  # 合规红线提前拦截：生产语义下不允许 Mock 外部适配器（避免容器启动即崩溃）
  # 平台不碰钱，需要真实接入的只有短信 / 邮件 / 实名三类。
  local app_env bad=""
  app_env=$(envval APP_ENV production)
  if [ "$(envval SMS_ADAPTER mock)" = "mock" ]; then bad="${bad} SMS_ADAPTER"; fi
  if [ "$(envval EMAIL_ADAPTER mock)" = "mock" ]; then bad="${bad} EMAIL_ADAPTER"; fi
  if [ "$(envval KYC_ADAPTER mock)" = "mock" ]; then bad="${bad} KYC_ADAPTER"; fi
  if [ "$app_env" != "demo" ] && [ -n "$bad" ]; then
    fail "APP_ENV=${app_env} 且${bad} 为 mock：生产环境禁止 Mock 外部适配器。若为内部演示实例，请显式设置 APP_ENV=demo。"
  fi
}

# 读取 .env.production 中的单个变量（无则用默认值）
envval() {
  local v
  v=$(grep -E "^$1=" deploy/.env.production | head -1 | cut -d= -f2- || true)
  printf '%s' "${v:-$2}"
}

# 幂等初始化数据库结构：
#   若 public."User" 表已存在则跳过；否则用 prisma/init.sql 建表。
# 运行容器不依赖 Prisma CLI，避免 standalone 镜像内 CLI 依赖树不完整的问题。
ensure_schema() {
  local pg_user pg_db
  pg_user=$(envval POSTGRES_USER crowd)
  pg_db=$(envval POSTGRES_DB crowd_demand)

  log "等待数据库就绪..."
  for i in $(seq 1 40); do
    if $COMPOSE exec -T postgres pg_isready -U "$pg_user" -d "$pg_db" >/dev/null 2>&1; then
      break
    fi
    if [ "$i" -eq 40 ]; then fail "数据库 80s 内未就绪"; fi
    sleep 2
  done

  local exists
  exists=$($COMPOSE exec -T postgres psql -U "$pg_user" -d "$pg_db" -tAc \
    "SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='User' LIMIT 1" \
    2>/dev/null | tr -d '[:space:]')

  if [ "$exists" = "1" ]; then
    log "数据库结构已存在，跳过初始化"
    return 0
  fi

  [ -f prisma/init.sql ] || fail "缺少 prisma/init.sql（执行：npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/init.sql）"
  log "应用 prisma/init.sql 初始化数据库结构..."
  $COMPOSE exec -T postgres psql -v ON_ERROR_STOP=1 -U "$pg_user" -d "$pg_db" -f - < prisma/init.sql >/dev/null
  log "数据库结构初始化完成"
}

# 增量补丁：按文件名顺序应用 prisma/patches/*.sql，用 _SchemaPatch 表记账，
# 已应用过的跳过——这样既能补上既有库缺的列/表，又不会重复执行带副作用的语句
# （例如 clue-sources-all 会把渠道 enabled 全置 true，反复执行会覆盖运营的手工停用）。
# 空库场景下 init.sql 已含最新结构，此处补丁基本是空操作，但会一并记账。
apply_patches() {
  local pg_user pg_db
  pg_user=$(envval POSTGRES_USER crowd)
  pg_db=$(envval POSTGRES_DB crowd_demand)

  $COMPOSE exec -T postgres psql -v ON_ERROR_STOP=1 -U "$pg_user" -d "$pg_db" -c \
    'CREATE TABLE IF NOT EXISTS "_SchemaPatch" ("name" TEXT PRIMARY KEY, "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT now())' \
    >/dev/null

  local applied
  applied=$($COMPOSE exec -T postgres psql -U "$pg_user" -d "$pg_db" -tAc \
    'SELECT "name" FROM "_SchemaPatch"' 2>/dev/null | tr -d '\r')

  local n=0 f name
  for f in prisma/patches/*.sql; do
    [ -e "$f" ] || continue
    name=$(basename "$f")
    if printf '%s\n' "$applied" | grep -Fqx "$name"; then
      continue
    fi
    log "应用补丁 ${name} ..."
    $COMPOSE exec -T postgres psql -v ON_ERROR_STOP=1 -U "$pg_user" -d "$pg_db" -f - < "$f" >/dev/null
    $COMPOSE exec -T postgres psql -v ON_ERROR_STOP=1 -U "$pg_user" -d "$pg_db" -c \
      "INSERT INTO \"_SchemaPatch\" (\"name\") VALUES ('$name') ON CONFLICT DO NOTHING" >/dev/null
    n=$((n + 1))
  done
  log "补丁检查完成（本次应用 ${n} 个）"
}

case "${1:-up}" in
  up)
    check_prereq
    log "构建镜像（首次约 3-6 分钟）..."
    $COMPOSE build
    log "启动数据库与缓存..."
    $COMPOSE up -d postgres redis
    ensure_schema
    apply_patches
    log "启动应用与网关..."
    $COMPOSE up -d
    log "等待应用健康检查..."
    for i in $(seq 1 45); do
      state=$(docker inspect --format '{{.State.Health.Status}}' crowd-demand-app 2>/dev/null || echo "unknown")
      if [ "$state" = "healthy" ]; then
        log "应用已就绪"
        break
      fi
      if [ "$i" -eq 45 ]; then
        $COMPOSE logs --tail=60 app
        fail "健康检查超时，请查看上方日志"
      fi
      sleep 2
    done
    PORT=$(grep -E '^HTTP_PORT=' deploy/.env.production | cut -d= -f2- || echo 80)
    # nginx 的 upstream 只在自身启动时解析一次 app:3000，app 容器重建后 IP 会变，
    # 不重载 nginx 会一直打到已消失的旧 IP（表现为部署成功但整站 502）。
    # reload 会重读配置并重新解析上游，且不断开现有连接。
    log "重载网关以重新解析上游地址..."
    $COMPOSE exec -T nginx nginx -s reload >/dev/null 2>&1 || $COMPOSE restart nginx >/dev/null 2>&1 || true
    sleep 1
    for i in $(seq 1 10); do
      if curl -fsS -m 5 -o /dev/null "http://127.0.0.1:${PORT:-80}/api/health" 2>/dev/null; then
        log "网关连通性正常"
        break
      fi
      if [ "$i" -eq 10 ]; then fail "网关 10 次探测仍不可达，请检查 nginx 配置与 app 容器状态"; fi
      sleep 1
    done
    APP_URL=$(grep -E '^NEXT_PUBLIC_APP_URL=' deploy/.env.production | cut -d= -f2- || echo "")
    log "部署完成：${APP_URL:-http://localhost:${PORT:-80}}"
    log "健康检查：curl http://127.0.0.1:${PORT:-80}/api/health"
    ;;
  logs)    $COMPOSE logs -f --tail=100 "${2:-app}" ;;
  migrate) check_prereq; $COMPOSE up -d postgres; ensure_schema; apply_patches ;;
  # restart 会换掉 app 容器 IP，必须同步重载 nginx，否则整站 502
  restart) $COMPOSE restart app && $COMPOSE exec -T nginx nginx -s reload >/dev/null 2>&1 || $COMPOSE restart nginx ;;
  down)    $COMPOSE down ;;
  status)  $COMPOSE ps ;;
  *)       fail "未知命令：$1（可用：up | migrate | logs | restart | down | status）" ;;
esac
