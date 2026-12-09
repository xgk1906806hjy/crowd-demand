-- ============================================================
-- 2026-12-09 需求线索分类（F29 v1.0）
--
-- 问题：采集提示词把「需求」等同于「缺一个可复用的软件/工具」，来源又集中在
--       技术社区，导致热榜清一色是技术类需求，大众常见问题（办事、健康、教育、
--       家庭、消费、出行）基本采不到。
--
-- 改动：线索新增 category（TECH 技术类 / DAILY 大众类 / OTHER 其他），
--       采集候选缓冲区同样带上分类，供小时聚合按类合并与入库。
--
-- 幂等：可重复执行（枚举用异常捕获、列用 IF NOT EXISTS、回填只针对 OTHER）。
-- ============================================================

-- 1. 枚举
DO $$
BEGIN
  CREATE TYPE "ClueCategory" AS ENUM ('TECH', 'DAILY', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- 2. 线索分类列（默认 OTHER，回填后再修正）
ALTER TABLE "DemandClue"
  ADD COLUMN IF NOT EXISTS "category" "ClueCategory" NOT NULL DEFAULT 'OTHER';

-- 3. 候选缓冲区分类列（可空：未判定过的历史候选没有分类）
ALTER TABLE "ClueCandidate"
  ADD COLUMN IF NOT EXISTS "category" "ClueCategory";

-- 4. 分类维度索引（分类页按「分类 + 状态 + 提及人数」取榜）
CREATE INDEX IF NOT EXISTS "DemandClue_category_status_mentionerCount_idx"
  ON "DemandClue" ("category", "status", "mentionerCount");

-- 5. 历史数据回填：按关键词粗分，剩余保持 OTHER
--    技术类：标题/摘要命中技术词
UPDATE "DemandClue"
SET "category" = 'TECH'
WHERE "category" = 'OTHER'
  AND (title || ' ' || summary) ~ '(代码|编程|接口|数据库|服务器|部署|爬虫|脚本|插件|框架|算法|前端|后端|运维|开发|程序员|架构|编译|组件|SDK|API|Docker|Linux|Git|小程序|网页|网站|软件|系统|工具|模型|引擎|协议|缓存|并发|测试用例|正则)';

-- 大众类：命中生活/办事/健康/教育/家庭类词
UPDATE "DemandClue"
SET "category" = 'DAILY'
WHERE "category" = 'OTHER'
  AND (title || ' ' || summary) ~ '(孩子|小孩|老人|父母|家人|看病|医院|挂号|医保|社保|公积金|租房|买房|装修|搬家|快递|外卖|做饭|菜谱|减肥|健身|旅游|出行|宠物|学费|辅导|保姆|保洁|维修|缴费|宽带|物业|相亲|结婚|月子|驾考|违章|邻里|社区)';
