import { NextRequest } from "next/server";
import { UserRole } from "@prisma/client";
import { getSessionUser } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, ok, DomainError } from "@/domain/shared/result";
import { ClueService, parseClueCategory } from "@/domain/clue/service";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/clues —— 运营查看全部线索与来源（F29）。
 * 查询参数：category（TECH | DAILY | OTHER，缺省=全部）。
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));
  if (!user.roles.includes(UserRole.OPERATOR)) {
    return toResponse(err("仅运营方可查看线索", DomainError.FORBIDDEN));
  }
  const category = parseClueCategory(req.nextUrl.searchParams.get("category"));
  const service = new ClueService();
  const [items, sources, counts] = await Promise.all([
    service.listForAdmin(category),
    service.listSources(),
    service.categoryCounts(),
  ]);
  return toResponse(ok({ items, sources, counts }));
}
