-- v0.9 回归需求本身：去掉无偿 / 众筹 / 悬赏三模式与全部资金链路
-- 幂等，可重复执行。
--
-- 变更要点：
--   1. Need 新增 budgetNote（备注预算）与 commitmentAcceptedAt/commitmentVersion（免责承诺留痕）
--   2. 历史状态归一：PLEDGING/BIDDING/ACCEPTING → IN_PROGRESS，FAILED/REFUNDED → CLOSED
--   3. 删除三模式与资金相关列（mode/bounty*/vote*/targetAmount/pledgedAmount）
--   4. 删除资金与投票表：BountyEscrow / Vote / Pledge / LedgerEntry / PaymentOrder
--      ProposalVote / Project / Milestone / Payout / Review
--   5. Proposal 的 quote / durationDays 改为可空（仅作参考），新增 contact

-- ---------- 1. 新状态值（必须单独一条语句，psql 自动提交后才可被后续 UPDATE 使用）----------
ALTER TYPE "NeedStatus" ADD VALUE IF NOT EXISTS 'CLOSED';

-- ---------- 2. Need 新增列 ----------
ALTER TABLE "Need" ADD COLUMN IF NOT EXISTS "budgetNote" TEXT;
ALTER TABLE "Need" ADD COLUMN IF NOT EXISTS "commitmentAcceptedAt" TIMESTAMPTZ;
ALTER TABLE "Need" ADD COLUMN IF NOT EXISTS "commitmentVersion" TEXT;

-- ---------- 3. 历史状态归一 ----------
UPDATE "Need" SET "status" = 'IN_PROGRESS' WHERE "status" IN ('PLEDGING', 'BIDDING', 'ACCEPTING');
UPDATE "Need" SET "status" = 'CLOSED' WHERE "status" IN ('FAILED', 'REFUNDED');

-- ---------- 4. Proposal 调整 ----------
ALTER TABLE "Proposal" ALTER COLUMN "quote" DROP NOT NULL;
ALTER TABLE "Proposal" ALTER COLUMN "durationDays" DROP NOT NULL;
ALTER TABLE "Proposal" ADD COLUMN IF NOT EXISTS "contact" TEXT;

-- ---------- 5. 删除资金 / 投票表（CASCADE 处理外键依赖）----------
DROP TABLE IF EXISTS "Review" CASCADE;
DROP TABLE IF EXISTS "Payout" CASCADE;
DROP TABLE IF EXISTS "Milestone" CASCADE;
DROP TABLE IF EXISTS "Project" CASCADE;
DROP TABLE IF EXISTS "ProposalVote" CASCADE;
DROP TABLE IF EXISTS "LedgerEntry" CASCADE;
DROP TABLE IF EXISTS "Pledge" CASCADE;
DROP TABLE IF EXISTS "PaymentOrder" CASCADE;
DROP TABLE IF EXISTS "BountyEscrow" CASCADE;
DROP TABLE IF EXISTS "Vote" CASCADE;

-- ---------- 6. 删除三模式与资金相关列 ----------
ALTER TABLE "Need" DROP COLUMN IF EXISTS "mode";
ALTER TABLE "Need" DROP COLUMN IF EXISTS "bountyAmount";
ALTER TABLE "Need" DROP COLUMN IF EXISTS "bountyDeadline";
ALTER TABLE "Need" DROP COLUMN IF EXISTS "voteThreshold";
ALTER TABLE "Need" DROP COLUMN IF EXISTS "voteCount";
ALTER TABLE "Need" DROP COLUMN IF EXISTS "targetAmount";
ALTER TABLE "Need" DROP COLUMN IF EXISTS "pledgedAmount";

-- ---------- 7. 索引整理 ----------
DROP INDEX IF EXISTS "Need_status_voteCount_idx";
DROP INDEX IF EXISTS "Need_status_pledgedAmount_idx";
DROP INDEX IF EXISTS "Need_mode_status_idx";
CREATE INDEX IF NOT EXISTS "Need_status_publishedAt_idx" ON "Need" ("status", "publishedAt");
CREATE INDEX IF NOT EXISTS "Need_requesterId_idx" ON "Need" ("requesterId");
