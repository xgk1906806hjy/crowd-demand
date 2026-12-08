-- P1 增强（F21-F27）schema 增量：设备指纹、承诺档位/退出、交付物、开发者资料、评价
-- 幂等，可重复执行。用法：
--   docker exec -i crowd-demand-db psql -U crowd -d crowd_demand < prisma/patches/2026-12-08-p1.sql

-- ---------- F22 反刷票：设备指纹 ----------
ALTER TABLE "Vote" ADD COLUMN IF NOT EXISTS "deviceHash" TEXT;
CREATE INDEX IF NOT EXISTS "Vote_needId_deviceHash_idx" ON "Vote" ("needId", "deviceHash");
CREATE INDEX IF NOT EXISTS "Vote_userId_createdAt_idx" ON "Vote" ("userId", "createdAt");

-- ---------- F23 承诺档位与退出 ----------
ALTER TABLE "Pledge" ADD COLUMN IF NOT EXISTS "tier" TEXT;
ALTER TABLE "Pledge" ADD COLUMN IF NOT EXISTS "refundedAt" TIMESTAMPTZ;

-- ---------- F25 交付物 ----------
ALTER TABLE "Milestone" ADD COLUMN IF NOT EXISTS "deliverables" JSONB;

-- ---------- F24 开发者资料与作品集 ----------
CREATE TABLE IF NOT EXISTS "BuilderProfile" (
  "id"             TEXT PRIMARY KEY,
  "userId"         TEXT NOT NULL UNIQUE REFERENCES "User"("id") ON DELETE RESTRICT,
  "headline"       TEXT,
  "bio"            TEXT,
  "skills"         TEXT[] NOT NULL DEFAULT '{}',
  "portfolioUrl"   TEXT,
  "verifiedStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "reviewNote"     TEXT,
  "reviewedAt"     TIMESTAMPTZ,
  "createdAt"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "BuilderProfile_verifiedStatus_idx" ON "BuilderProfile" ("verifiedStatus");

CREATE TABLE IF NOT EXISTS "PortfolioItem" (
  "id"          TEXT PRIMARY KEY,
  "profileId"   TEXT NOT NULL REFERENCES "BuilderProfile"("id") ON DELETE CASCADE,
  "title"       TEXT NOT NULL,
  "description" TEXT,
  "url"         TEXT,
  "imageUrl"    TEXT,
  "sort"        INTEGER NOT NULL DEFAULT 0,
  "createdAt"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "PortfolioItem_profileId_sort_idx" ON "PortfolioItem" ("profileId", "sort");

-- ---------- F26 交付后双向评价 ----------
CREATE TABLE IF NOT EXISTS "Review" (
  "id"        TEXT PRIMARY KEY,
  "projectId" TEXT NOT NULL REFERENCES "Project"("id") ON DELETE RESTRICT,
  "needId"    TEXT NOT NULL REFERENCES "Need"("id") ON DELETE RESTRICT,
  "authorId"  TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "targetId"  TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT,
  "direction" TEXT NOT NULL,
  "rating"    INTEGER NOT NULL,
  "comment"   TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE ("projectId", "authorId")
);
CREATE INDEX IF NOT EXISTS "Review_targetId_createdAt_idx" ON "Review" ("targetId", "createdAt");
