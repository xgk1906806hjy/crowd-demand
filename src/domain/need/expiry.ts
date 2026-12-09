import { NeedStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { writeAudit } from "@/domain/shared/audit";
import { AUTO_CLOSABLE_STATUSES, isAutoClosable } from "@/domain/need/state-machine";
import { transitionNeedInTx } from "@/domain/need/transition";

/**
 * 需求展示有效期（F35）——「最长展示时间」。
 *
 * 规则：
 * 1. 需求每发生一次生命周期变化（状态流转，含系统自动关闭与发起者重新打开），
 *    `Need.lastActivityAt` 刷新为当前时间，展示有效期回到 30 天。
 * 2. 处于「征集中 / 对接中」的需求，连续 30 天没有任何生命周期变化，由系统自动关闭，
 *    写状态日志（actorId 为空表示系统）与审计日志。
 * 3. 已关闭的需求发起者可以自行重新打开，重新打开同样刷新计时。
 * 4. 草稿不对外展示、已完成是终态，两者都不参与自动关闭。
 *
 * 触发：cron 定时任务（`needs-expire`）+ 读路径兜底（节流版 `sweepIdleNeeds`），
 * 保证即使 cron 容器异常，页面上也不会长期挂着本该关闭的需求。
 */

const DAY_MS = 24 * 3600 * 1000;

/** 最长展示时间：连续多少天无生命周期变化就自动关闭。 */
export const NEED_MAX_IDLE_DAYS = 30;

/** 自动关闭写入状态日志的原因文案。 */
export const AUTO_CLOSE_REASON = `连续 ${NEED_MAX_IDLE_DAYS} 天无生命周期变化，系统自动关闭`;

/** 读路径兜底扫描的最小间隔（毫秒），避免每个请求都扫一遍表。 */
export const IDLE_SWEEP_INTERVAL_MS = 5 * 60 * 1000;

const SWEEP_STATE_KEY = "need-idle-sweep";

/** 展示有效期的截止时间：最后一次生命周期变化 + 30 天。 */
export function autoCloseAt(lastActivityAt: Date): Date {
  return new Date(lastActivityAt.getTime() + NEED_MAX_IDLE_DAYS * DAY_MS);
}

/** 距离自动关闭还剩多少天（向上取整；≤0 表示已到期）。 */
export function idleDaysLeft(lastActivityAt: Date, now: Date = new Date()): number {
  return Math.ceil((autoCloseAt(lastActivityAt).getTime() - now.getTime()) / DAY_MS);
}

/** 该需求此刻是否已到期（仅活跃状态参与判定）。 */
export function isIdleExpired(
  status: NeedStatus,
  lastActivityAt: Date | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!lastActivityAt) return false;
  if (!isAutoClosable(status)) return false;
  return autoCloseAt(lastActivityAt).getTime() <= now.getTime();
}

export interface AutoCloseSummary {
  /** 扫描到的到期需求数 */
  scanned: number;
  /** 实际关闭成功数（并发下被他人抢先流转的会少于此值） */
  closed: number;
  closedIds: string[];
  ranAt: string;
}

type DbLike = typeof prisma;

/**
 * 扫描并关闭所有到期的需求（无节流，供 cron 与强制刷新调用）。
 *
 * 逐条走 `transitionNeedInTx`：并发下如果需求在扫描后已被发起者流转，
 * 条件更新会失败（返回 false），此时跳过，不覆盖用户的操作。
 */
export async function autoCloseStaleNeeds(
  options: { db?: DbLike; now?: Date; limit?: number } = {},
): Promise<AutoCloseSummary> {
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  const limit = Math.min(500, Math.max(1, options.limit ?? 200));
  const cutoff = new Date(now.getTime() - NEED_MAX_IDLE_DAYS * DAY_MS);

  const stale = await db.need.findMany({
    where: {
      status: { in: [...AUTO_CLOSABLE_STATUSES] },
      lastActivityAt: { lte: cutoff },
    },
    select: { id: true, status: true, lastActivityAt: true },
    orderBy: { lastActivityAt: "asc" },
    take: limit,
  });

  const closedIds: string[] = [];
  for (const need of stale) {
    // 应用层二次判定：既防索引/时区意外，也保证只有真正到期的活跃需求会被关闭
    if (!isIdleExpired(need.status, need.lastActivityAt, now)) continue;

    const moved = await db.$transaction((tx) =>
      transitionNeedInTx(tx, {
        needId: need.id,
        from: need.status,
        to: NeedStatus.CLOSED,
        reason: AUTO_CLOSE_REASON,
        actorId: null,
      }),
    );
    if (!moved) continue;

    closedIds.push(need.id);
    await writeAudit({
      action: "NEED",
      target: `need:${need.id}`,
      detail: {
        event: "NEED_AUTO_CLOSED",
        from: need.status,
        to: NeedStatus.CLOSED,
        lastActivityAt: need.lastActivityAt.toISOString(),
        idleDays: NEED_MAX_IDLE_DAYS,
      },
    });
  }

  return { scanned: stale.length, closed: closedIds.length, closedIds, ranAt: now.toISOString() };
}

/**
 * 读路径兜底扫描：按 `IDLE_SWEEP_INTERVAL_MS` 节流，避免每个请求都扫表。
 *
 * 任何异常都不向上抛——兜底扫描失败不能影响正常的浏览与流转。
 */
export async function sweepIdleNeeds(
  options: { db?: DbLike; now?: Date; force?: boolean } = {},
): Promise<AutoCloseSummary | null> {
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();

  try {
    if (!options.force) {
      const state = await db.cronState.findUnique({ where: { key: SWEEP_STATE_KEY } });
      if (state && now.getTime() - state.lastRunAt.getTime() < IDLE_SWEEP_INTERVAL_MS) {
        return null;
      }
    }

    const summary = await autoCloseStaleNeeds({ db, now });

    await db.cronState.upsert({
      where: { key: SWEEP_STATE_KEY },
      update: { lastRunAt: now },
      create: { key: SWEEP_STATE_KEY, lastRunAt: now },
    });

    return summary;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(`[need-expiry] 兜底扫描失败，跳过本轮：${message}`);
    return null;
  }
}
