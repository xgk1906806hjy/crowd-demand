-- 清理冒烟测试残留（2026-12-08 20:15）
-- 精确按 id 删除，不动种子数据（cnd% / u_%）、管理员账号与用户手动发布的需求。
BEGIN;

CREATE TEMP TABLE kill_need (id text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO kill_need VALUES
  ('cmxenbr7b000unv01oil0hpgn'),   -- 冒烟测试需求 96731130（第一次冒烟）
  ('cmxenrccb002pnv01g12wret7');   -- 冒烟测试需求 96731858（第二次冒烟）

CREATE TEMP TABLE kill_user (id text PRIMARY KEY) ON COMMIT DROP;
INSERT INTO kill_user VALUES
  ('cmxenbq0k0004nv011n0f1wkr'),   -- 13996731130
  ('cmxenbqdj0009nv01xjfc5mrh'),   -- 13896731130
  ('cmxenbqo4000env01f6hl3gp7'),   -- 13796731130
  ('cmxenrb8w001znv01fqa2cqyh'),   -- 13996731858
  ('cmxenrbli0024nv01e3heuks6'),   -- 13896731858
  ('cmxenrby80029nv01mlb5pkq9');   -- 13796731858

-- 需求相关（按外键顺序）
DELETE FROM "Proposal"      WHERE "needId" IN (SELECT id FROM kill_need);
DELETE FROM "NeedStatusLog" WHERE "needId" IN (SELECT id FROM kill_need);
DELETE FROM "Report"        WHERE "targetType" = 'NEED' AND "targetId" IN (SELECT id FROM kill_need);
DELETE FROM "Need"          WHERE id      IN (SELECT id FROM kill_need);

-- 账号相关（PortfolioItem 随 BuilderProfile 级联删除；会话为 JWT，无 Session 表）
DELETE FROM "Proposal"      WHERE "builderId" IN (SELECT id FROM kill_user);
DELETE FROM "KycRecord"     WHERE "userId"    IN (SELECT id FROM kill_user);
DELETE FROM "BuilderProfile" WHERE "userId"   IN (SELECT id FROM kill_user);
DELETE FROM "AuditLog"      WHERE "actorId"   IN (SELECT id FROM kill_user);
DELETE FROM "User"          WHERE id          IN (SELECT id FROM kill_user);

-- 自检：清理后不应再有冒烟标题或冒烟手机号
DO $$
DECLARE bad int;
BEGIN
  SELECT count(*) INTO bad FROM "Need" WHERE title LIKE '冒烟测试需求%';
  IF bad > 0 THEN RAISE EXCEPTION '仍有 % 条冒烟需求未清理', bad; END IF;
  SELECT count(*) INTO bad FROM "User" WHERE phone IN (
    '13996731130','13896731130','13796731130','13996731858','13896731858','13796731858');
  IF bad > 0 THEN RAISE EXCEPTION '仍有 % 个冒烟账号未清理', bad; END IF;
END $$;

COMMIT;
