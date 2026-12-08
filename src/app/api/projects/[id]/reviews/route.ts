import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, DomainError } from "@/domain/shared/result";
import { ReviewService } from "@/domain/review/service";

export const dynamic = "force-dynamic";

/** POST /api/projects/[id]/reviews —— 交付后评价（F26），需求方/开发者各一次。 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));

  const { id } = await ctx.params;
  let body: { rating?: unknown; comment?: unknown };
  try {
    body = (await req.json()) as { rating?: unknown; comment?: unknown };
  } catch {
    return toResponse(err("请求体格式不正确", DomainError.VALIDATION));
  }

  return toResponse(
    await new ReviewService().create(session.userId, id, {
      rating: body.rating,
      comment: body.comment,
    }),
  );
}
