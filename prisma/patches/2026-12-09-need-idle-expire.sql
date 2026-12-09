-- ============================================================
-- 2026-12-09 需求展示有效期（F35）
--
-- 需求此前没有「最长展示时间」：一条需求可以无限期挂在广场上，
-- 发起者忘了关、应征者看到的全是僵尸需求。
--
-- 规则：每次状态流转刷新 lastActivityAt；连续 30 天无变化自动关闭；
--       关闭后发起者可自行重新打开，重新打开同样刷新计时。
--
-- 幂等：可重复执行（回填只针对 NULL 行，不会覆盖已有计时）。
-- ============================================================

-- 1. 先加可空列，避免旧行被 DEFAULT now() 污染成「刚刚活跃」
ALTER TABLE "Need" ADD COLUMN IF NOT EXISTS "lastActivityAt" TIMESTAMP(3);

-- 2. 回填：取该需求最后一次状态流转时间；没有日志则退回 updatedAt / createdAt
UPDATE "Need" n
SET "lastActivityAt" = COALESCE(
      (SELECT MAX(l."createdAt") FROM "NeedStatusLog" l WHERE l."needId" = n."id"),
      n."updatedAt",
      n."createdAt"
    )
WHERE n."lastActivityAt" IS NULL;

-- 3. 收紧为非空 + 默认当前时间（与 schema.prisma 的 @default(now()) 对齐）
ALTER TABLE "Need" ALTER COLUMN "lastActivityAt" SET NOT NULL;
ALTER TABLE "Need" ALTER COLUMN "lastActivityAt" SET DEFAULT CURRENT_TIMESTAMP;

-- 4. 自动关闭扫描索引（status + lastActivityAt）
CREATE INDEX IF NOT EXISTS "Need_status_lastActivityAt_idx"
  ON "Need" ("status", "lastActivityAt");
