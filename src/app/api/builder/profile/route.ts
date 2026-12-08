import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, DomainError } from "@/domain/shared/result";
import { BuilderService } from "@/domain/builder/service";

export const dynamic = "force-dynamic";

/** GET /api/builder/profile —— 我的开发者资料（F24）。 */
export async function GET() {
  const session = await getSession();
  if (!session) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));
  return toResponse(await new BuilderService().getMine(session.userId));
}

/** POST /api/builder/profile —— 新建/更新资料，提交后进入待审核。 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return toResponse(err("请求体格式不正确", DomainError.VALIDATION));
  }

  return toResponse(
    await new BuilderService().upsert(session.userId, {
      headline: body.headline,
      bio: body.bio,
      skills: body.skills,
      portfolioUrl: body.portfolioUrl,
      items: body.items,
    }),
  );
}
