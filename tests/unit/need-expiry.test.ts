import { describe, it, expect, vi, beforeEach } from "vitest";
import { NeedStatus } from "@prisma/client";
import {
  NEED_MAX_IDLE_DAYS,
  AUTO_CLOSE_REASON,
  autoCloseAt,
  idleDaysLeft,
  isIdleExpired,
  autoCloseStaleNeeds,
  sweepIdleNeeds,
  IDLE_SWEEP_INTERVAL_MS,
} from "@/domain/need/expiry";

vi.mock("@/domain/shared/audit", () => ({ writeAudit: vi.fn().mockResolvedValue({}) }));

const DAY = 24 * 3600 * 1000;

type MemNeed = { id: string; status: NeedStatus; lastActivityAt: Date };

function makeDb(initial: MemNeed[]) {
  const needs = new Map(initial.map((n) => [n.id, { ...n }]));
  const logs: Array<Record<string, unknown>> = [];
  const cronStates = new Map<string, { key: string; lastRunAt: Date }>();
  const ctx = { conflict: false, findManyCalls: 0 };

  const db = {
    need: {
      findMany: async ({
        where,
      }: {
        where: { status: { in: NeedStatus[] }; lastActivityAt: { lte: Date } };
      }) => {
        ctx.findManyCalls += 1;
        return [...needs.values()]
          .filter(
            (n) =>
              where.status.in.includes(n.status) &&
              n.lastActivityAt.getTime() <= where.lastActivityAt.lte.getTime(),
          )
          .map((n) => ({ ...n }));
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status: NeedStatus };
        data: Record<string, unknown>;
      }) => {
        if (ctx.conflict) return { count: 0 };
        const n = needs.get(where.id);
        if (!n || n.status !== where.status) return { count: 0 };
        Object.assign(n, data);
        return { count: 1 };
      },
    },
    needStatusLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const l = { id: `l${logs.length + 1}`, createdAt: new Date(), ...data };
        logs.push(l);
        return l;
      },
    },
    cronState: {
      findUnique: async ({ where }: { where: { key: string } }) => cronStates.get(where.key) ?? null,
      upsert: async ({
        where,
        update,
      }: {
        where: { key: string };
        update: { lastRunAt: Date };
        create: { key: string; lastRunAt: Date };
      }) => {
        const row = { key: where.key, lastRunAt: update.lastRunAt };
        cronStates.set(where.key, row);
        return row;
      },
    },
    $transaction: async (arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: unknown) => Promise<unknown>)(db)
        : Promise.all(arg as Promise<unknown>[]),
  };

  return { db, needs, logs, cronStates, ctx };
}

describe("展示有效期规则（F35）", () => {
  it("最长展示时间为 30 天", () => {
    expect(NEED_MAX_IDLE_DAYS).toBe(30);
  });

  it("自动关闭时间 = 最后一次生命周期变化 + 30 天", () => {
    const at = new Date("2026-12-01T00:00:00Z");
    expect(autoCloseAt(at).toISOString()).toBe(new Date(at.getTime() + 30 * DAY).toISOString());
  });

  it("剩余天数向上取整，到期后为 0 或负数", () => {
    const now = new Date("2026-12-09T00:00:00Z");
    expect(idleDaysLeft(new Date(now.getTime() - 29 * DAY), now)).toBe(1);
    expect(idleDaysLeft(new Date(now.getTime() - 30 * DAY), now)).toBe(0);
    expect(idleDaysLeft(new Date(now.getTime() - 31 * DAY), now)).toBe(-1);
  });

  it("只有征集中 / 对接中会到期", () => {
    const old = new Date(Date.now() - 40 * DAY);
    expect(isIdleExpired(NeedStatus.COLLECTING, old)).toBe(true);
    expect(isIdleExpired(NeedStatus.IN_PROGRESS, old)).toBe(true);
    expect(isIdleExpired(NeedStatus.DRAFT, old)).toBe(false);
    expect(isIdleExpired(NeedStatus.COMPLETED, old)).toBe(false);
    expect(isIdleExpired(NeedStatus.CLOSED, old)).toBe(false);
    expect(isIdleExpired(NeedStatus.COLLECTING, new Date())).toBe(false);
    expect(isIdleExpired(NeedStatus.COLLECTING, null)).toBe(false);
  });
});

describe("autoCloseStaleNeeds（F35）", () => {
  const now = new Date("2026-12-09T00:00:00Z");
  let ctx: ReturnType<typeof makeDb>;

  beforeEach(() => {
    ctx = makeDb([
      { id: "stale-collecting", status: NeedStatus.COLLECTING, lastActivityAt: new Date(now.getTime() - 31 * DAY) },
      { id: "stale-progress", status: NeedStatus.IN_PROGRESS, lastActivityAt: new Date(now.getTime() - 45 * DAY) },
      { id: "fresh", status: NeedStatus.COLLECTING, lastActivityAt: new Date(now.getTime() - 3 * DAY) },
      { id: "edge", status: NeedStatus.COLLECTING, lastActivityAt: new Date(now.getTime() - 29 * DAY) },
      { id: "done", status: NeedStatus.COMPLETED, lastActivityAt: new Date(now.getTime() - 90 * DAY) },
      { id: "draft", status: NeedStatus.DRAFT, lastActivityAt: new Date(now.getTime() - 90 * DAY) },
    ]);
  });

  it("只关闭到期的征集中 / 对接中需求", async () => {
    const res = await autoCloseStaleNeeds({ db: ctx.db as never, now });
    expect(res.closed).toBe(2);
    expect(res.closedIds.sort()).toEqual(["stale-collecting", "stale-progress"]);

    expect(ctx.needs.get("stale-collecting")!.status).toBe(NeedStatus.CLOSED);
    expect(ctx.needs.get("stale-progress")!.status).toBe(NeedStatus.CLOSED);
    expect(ctx.needs.get("fresh")!.status).toBe(NeedStatus.COLLECTING);
    expect(ctx.needs.get("edge")!.status).toBe(NeedStatus.COLLECTING);
    expect(ctx.needs.get("done")!.status).toBe(NeedStatus.COMPLETED);
    expect(ctx.needs.get("draft")!.status).toBe(NeedStatus.DRAFT);
  });

  it("自动关闭写状态日志：系统操作（actorId 为空）并带原因", async () => {
    await autoCloseStaleNeeds({ db: ctx.db as never, now });
    expect(ctx.logs).toHaveLength(2);
    for (const log of ctx.logs) {
      expect(log.toStatus).toBe(NeedStatus.CLOSED);
      expect(log.reason).toBe(AUTO_CLOSE_REASON);
      expect(log.actorId).toBeNull();
    }
  });

  it("自动关闭同时刷新计时（关闭后重新打开才是新的 30 天起点）", async () => {
    await autoCloseStaleNeeds({ db: ctx.db as never, now });
    expect(ctx.needs.get("stale-collecting")!.lastActivityAt.getTime()).toBeGreaterThan(
      now.getTime() - 1000,
    );
  });

  it("并发下被发起者抢先流转的需求不会被覆盖", async () => {
    ctx.ctx.conflict = true;
    const res = await autoCloseStaleNeeds({ db: ctx.db as never, now });
    expect(res.scanned).toBe(2);
    expect(res.closed).toBe(0);
    expect(ctx.logs).toHaveLength(0);
    expect(ctx.needs.get("stale-collecting")!.status).toBe(NeedStatus.COLLECTING);
  });

  it("没有到期需求时不产生任何写操作", async () => {
    const fresh = makeDb([
      { id: "a", status: NeedStatus.COLLECTING, lastActivityAt: new Date(now.getTime() - 1 * DAY) },
    ]);
    const res = await autoCloseStaleNeeds({ db: fresh.db as never, now });
    expect(res.scanned).toBe(0);
    expect(res.closed).toBe(0);
    expect(fresh.logs).toHaveLength(0);
  });
});

describe("sweepIdleNeeds 读路径兜底（F35）", () => {
  const now = new Date("2026-12-09T00:00:00Z");

  it("按间隔节流，避免每个请求都扫表", async () => {
    const ctx = makeDb([
      { id: "stale", status: NeedStatus.COLLECTING, lastActivityAt: new Date(now.getTime() - 31 * DAY) },
    ]);

    const first = await sweepIdleNeeds({ db: ctx.db as never, now });
    expect(first?.closed).toBe(1);

    const second = await sweepIdleNeeds({ db: ctx.db as never, now: new Date(now.getTime() + 1000) });
    expect(second).toBeNull();
    expect(ctx.ctx.findManyCalls).toBe(1);

    const third = await sweepIdleNeeds({
      db: ctx.db as never,
      now: new Date(now.getTime() + IDLE_SWEEP_INTERVAL_MS + 1000),
    });
    expect(third).not.toBeNull();
    expect(ctx.ctx.findManyCalls).toBe(2);
  });

  it("force 跳过节流", async () => {
    const ctx = makeDb([]);
    await sweepIdleNeeds({ db: ctx.db as never, now });
    await sweepIdleNeeds({ db: ctx.db as never, now, force: true });
    expect(ctx.ctx.findManyCalls).toBe(2);
  });

  it("扫描失败不向上抛，避免阻塞正常浏览与流转", async () => {
    const broken = {
      need: {
        findMany: async () => {
          throw new Error("db down");
        },
      },
      cronState: { findUnique: async () => null, upsert: async () => ({}) },
      $transaction: async () => undefined,
    };
    const res = await sweepIdleNeeds({ db: broken as never, now });
    expect(res).toBeNull();
  });
});
