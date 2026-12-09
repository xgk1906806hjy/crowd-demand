import { NextRequest } from "next/server";
import { toResponse } from "@/lib/api-response";
import { ok } from "@/domain/shared/result";
import { ClueService, parseClueCategory } from "@/domain/clue/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/clues/top —— 公开需求热榜（F29），按提及人数排序。
 * 查询参数：limit（1-50）、category（TECH | DAILY | OTHER，缺省=全部）。
 */
export async function GET(req: NextRequest) {
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? "20");
  const category = parseClueCategory(req.nextUrl.searchParams.get("category"));
  const service = new ClueService();
  const [items, counts] = await Promise.all([
    service.top(Number.isFinite(limit) ? limit : 20, category),
    service.categoryCounts(),
  ]);
  return toResponse(ok({ items, counts }));
}
