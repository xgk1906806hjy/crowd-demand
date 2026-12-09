-- 清理冒烟测试残留（deploy/smoke.sh 产物）
--
-- 设计要点：
--   1. 按「标题模式 + 账号关联」定位，不写死 id —— smoke.sh 每次跑都会生成新 id，
--      硬编码 id 的脚本跑第二次就清不干净（历史教训）。
--   2. 只删「仅参与过冒烟数据」的账号：若该账号还发布过其它需求或应征过其它需求，
--      一律保留，避免误删真实用户。
--   3. 幂等：可重复执行，无冒烟数据时为空操作。
--   4. 末尾 DO 块自检，异常则整体回滚，不会留下半清理状态。
--
-- 用法（服务器上）：
--   docker compose -f docker-compose.prod.yml --env-file deploy/.env.production \
--     exec -T postgres psql -U crowd -d crowd_demand -v ON_ERROR_STOP=1 -f - < prisma/cleanup-smoke.sql

BEGIN;

-- 冒烟需求：主用例「冒烟测试需求 <RUN>」、重开用例「冒烟测试需求-重开 <RUN>」，
-- 以及被服务端拒绝而未落库的「未勾承诺的需求 <RUN>」（留作兜底，正常为空）。
CREATE TEMP TABLE kill_need (id text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO kill_need (id)
SELECT id FROM "Need"
WHERE title LIKE '冒烟测试需求%'
   OR title LIKE '未勾承诺的需求%';

-- 冒烟账号：需求方 + 应征者；只清理「除冒烟数据外无任何业务痕迹」的账号。
CREATE TEMP TABLE kill_user (id text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO kill_user (id)
SELECT u.id FROM "User" u
WHERE (
        u.id IN (SELECT "requesterId" FROM "Need" WHERE id IN (SELECT id FROM kill_need))
     OR u.id IN (SELECT "builderId" FROM "Proposal" WHERE "needId" IN (SELECT id FROM kill_need))
      )
  AND u.username IS DISTINCT FROM 'admin'
  -- 还发布过其它需求 → 是真实用户，保留
  AND NOT EXISTS (
    SELECT 1 FROM "Need" n
    WHERE n."requesterId" = u.id AND n.id NOT IN (SELECT id FROM kill_need)
  )
  -- 还应征过其它需求 → 是真实用户，保留
  AND NOT EXISTS (
    SELECT 1 FROM "Proposal" p
    WHERE p."builderId" = u.id AND p."needId" NOT IN (SELECT id FROM kill_need)
  );

-- 需求侧（按外键顺序，先子后父）
DELETE FROM "Proposal"      WHERE "needId" IN (SELECT id FROM kill_need);
DELETE FROM "NeedStatusLog" WHERE "needId" IN (SELECT id FROM kill_need);
DELETE FROM "Report"        WHERE "targetType" = 'NEED' AND "targetId" IN (SELECT id FROM kill_need);
DELETE FROM "Need"          WHERE id      IN (SELECT id FROM kill_need);

-- 账号侧（PortfolioItem 随 BuilderProfile 级联删除；会话为 JWT，无 Session 表）
DELETE FROM "Proposal"       WHERE "builderId"  IN (SELECT id FROM kill_user);
DELETE FROM "NeedStatusLog"  WHERE "actorId"    IN (SELECT id FROM kill_user);
DELETE FROM "Report"         WHERE "reporterId" IN (SELECT id FROM kill_user);
DELETE FROM "KycRecord"      WHERE "userId"     IN (SELECT id FROM kill_user);
DELETE FROM "BuilderProfile" WHERE "userId"     IN (SELECT id FROM kill_user);
DELETE FROM "AuditLog"       WHERE "actorId"    IN (SELECT id FROM kill_user);
DELETE FROM "User"           WHERE id           IN (SELECT id FROM kill_user);

-- 自检：清理后不应再有冒烟需求、悬空引用或无业务痕迹的残留账号
DO $$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad FROM "Need" WHERE title LIKE '冒烟测试需求%';
  IF bad > 0 THEN RAISE EXCEPTION '仍有 % 条冒烟需求未清理', bad; END IF;

  SELECT count(*) INTO bad FROM "NeedStatusLog" l
   WHERE l."needId" NOT IN (SELECT id FROM "Need");
  IF bad > 0 THEN RAISE EXCEPTION '仍有 % 条状态日志悬空', bad; END IF;

  SELECT count(*) INTO bad FROM "Proposal" p
   WHERE p."needId" NOT IN (SELECT id FROM "Need")
      OR p."builderId" NOT IN (SELECT id FROM "User");
  IF bad > 0 THEN RAISE EXCEPTION '仍有 % 条应征悬空', bad; END IF;

  SELECT count(*) INTO bad FROM "User" u
   WHERE u.username IS DISTINCT FROM 'admin'
     AND u.id NOT IN (SELECT "requesterId" FROM "Need")
     AND u.id NOT IN (SELECT "builderId" FROM "Proposal")
     AND u.id NOT IN (SELECT "userId" FROM "BuilderProfile")
     AND u.id NOT IN (SELECT "userId" FROM "KycRecord");
  IF bad > 0 THEN RAISE EXCEPTION '仍有 % 个无业务痕迹的残留账号（可能是冒烟账号）', bad; END IF;
END $$;

COMMIT;
