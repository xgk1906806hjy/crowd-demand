import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, DomainError } from "@/domain/shared/result";
import { BuilderService } from "@/domain/builder/service";

export const dynamic = "force-dynamic";

/** POST /api/admin/builders/[id]/review —— 认证/驳回开发者资料（F24）。 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));
  if (!user.roles.includes("OPERATOR")) {
    return toResponse(err("仅运营方可审核", DomainError.FORBIDDEN));
  }

  const { id } = await ctx.params;
  let body: { decision?: unknown; note?: unknown };
  try {
    body = (await req.json()) as { decision?: unknown; note?: unknown };
  } catch {
    return toResponse(err("请求体格式不正确", DomainError.VALIDATION));
  }

  const decision = body.decision === "VERIFIED" ? "VERIFIED" : body.decision === "REJECTED" ? "REJECTED" : null;
  if (!decision) return toResponse(err("decision 仅支持 VERIFIED / REJECTED", DomainError.VALIDATION));

  return toResponse(
    await new BuilderService().review(
      user.userId,
      id,
      decision,
      typeof body.note === "string" ? body.note : undefined,
    ),
  );
}
