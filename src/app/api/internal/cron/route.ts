import { NextRequest } from "next/server";
import { env } from "@/lib/env";
import { toResponse } from "@/lib/api-response";
import { err, ok, DomainError } from "@/domain/shared/result";
import { collectClues } from "@/domain/clue/collect";
import { analyzeHourly } from "@/domain/clue/analyze";
import { autoCloseStaleNeeds } from "@/domain/need/expiry";

export const dynamic = "force-dynamic";

/**
 * POST /api/internal/cron —— 定时任务入口（F29 / F35）。
 *
 * 由部署侧的 cron 容器携带 `x-cron-secret` 定期调用：
 * - clues：外部渠道需求采集，写入候选缓冲区（按 CLUE_INGEST_INTERVAL_MIN 节流，默认 10 分钟）；
 * - clue-hourly：把最近一小时（约 6 轮）候选合并交模型聚类，提取重复度最高且有意义的需求后入库
 *   （按 CLUE_ANALYZE_INTERVAL_MIN 节流，默认 60 分钟）；
 * - needs-expire：关闭连续 30 天无生命周期变化的需求（F35）；
 * - all：三者依次执行（clues / clue-hourly 各自按间隔节流，needs-expire 每轮都扫）。
 * 可选 JSON body：{ "job": "clues" | "clue-hourly" | "needs-expire" | "all", "force": true }；
 * force 跳过节流，供联调/冒烟使用。
 * 未配置 CRON_SECRET 或密钥不匹配时一律拒绝，避免被公开触发。
 *
 * v0.9：原 expire（到期流拍退款）随资金链路一并下线；F35 的 needs-expire 与资金无关，
 * 只做「长期无变化的需求自动关闭」。
 */
export async function POST(req: NextRequest) {
  const secret = env.CRON_SECRET;
  if (!secret) {
    return toResponse(err("未配置 CRON_SECRET，定时任务已禁用", DomainError.SERVICE_UNAVAILABLE));
  }

  const provided = req.headers.get("x-cron-secret");
  if (!provided || provided !== secret) {
    return toResponse(err("定时任务密钥无效", DomainError.UNAUTHORIZED));
  }

  let job = "all";
  let force = false;
  try {
    const body = (await req.json()) as { job?: unknown; force?: unknown };
    if (
      body.job === "clues" ||
      body.job === "clue-hourly" ||
      body.job === "needs-expire" ||
      body.job === "all"
    ) {
      job = body.job;
    }
    if (body.force === true) force = true;
  } catch {
    // 无 body / 非 JSON：按默认 all 执行（兼容既有 cron 容器调用）
  }

  const out: Record<string, unknown> = { ranAt: new Date().toISOString() };
  if (job === "all" || job === "clues") {
    out.clues = await collectClues({ force });
  }
  if (job === "all" || job === "clue-hourly") {
    out.hourly = await analyzeHourly({ force });
  }
  if (job === "all" || job === "needs-expire") {
    out.needsExpire = await autoCloseStaleNeeds();
  }
  return toResponse(ok(out));
}
