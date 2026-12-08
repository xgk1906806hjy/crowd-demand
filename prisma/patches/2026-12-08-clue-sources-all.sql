-- F29 采集渠道全开：把 9 个来源全部登记为启用状态
-- 幂等，可重复执行。用法：
--   docker exec -i crowd-demand-db psql -U crowd -d crowd_demand < prisma/patches/2026-12-08-clue-sources-all.sql
--
-- 注意：本补丁只解决「库内 DemandSource.enabled 被停用」的情况。
-- 渠道是否真的参与采集还取决于环境变量 CLUE_SOURCES（见 .env.example，默认已含全部 9 个）；
-- websearch 另需配置 CLUE_SEARCH_API_URL，未配置时会被跳过并打印告警。

INSERT INTO "DemandSource" ("key", "name", "enabled", "createdAt") VALUES
  ('csdn',      'CSDN',           true, now()),
  ('weixin',    '微信公众号',      true, now()),
  ('juejin',    '掘金',           true, now()),
  ('douyin',    '抖音',           true, now()),
  ('kuaishou',  '快手',           true, now()),
  ('websearch', '联网搜索',        true, now()),
  ('v2ex',      'V2EX',           true, now()),
  ('hn',        'Hacker News',    true, now()),
  ('reddit',    'Reddit 许愿板',   true, now())
ON CONFLICT ("key") DO UPDATE SET "enabled" = true;

-- 兜底：历史遗留的停用记录一并恢复
UPDATE "DemandSource" SET "enabled" = true WHERE "enabled" = false;
