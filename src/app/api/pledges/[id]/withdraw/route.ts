import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, DomainError } from "@/domain/shared/result";
import { PledgeService } from "@/domain/pledge/service";

export const dynamic = "force-dynamic";

/** POST /api/pledges/[id]/withdraw —— 退出承诺（F23），仅截止前未锁定可退。 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));

  const { id } = await ctx.params;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? undefined;
  return toResponse(await new PledgeService().withdraw(session.userId, id, ip));
}
