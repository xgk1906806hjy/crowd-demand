-- ============================================================
-- 2026-12-09 应征附件（F12 增强）
--
-- 应征此前只能提交纯文本，开发者无法附原型图或方案文档，
-- 需求方只能靠文字判断方案质量。
--
-- 幂等：可重复执行。
-- ============================================================

-- 1. Proposal 新增附件列（与 Need.attachments 同构：存站内文件地址）
ALTER TABLE "Proposal" ADD COLUMN IF NOT EXISTS "attachments" TEXT[] NOT NULL DEFAULT '{}';

-- 2. 存量数据兜底：NULL 归一为空数组（理论上不会命中，DEFAULT 已生效）
UPDATE "Proposal" SET "attachments" = '{}' WHERE "attachments" IS NULL;
