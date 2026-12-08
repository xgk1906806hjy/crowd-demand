import { NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, DomainError } from "@/domain/shared/result";
import { BuilderService } from "@/domain/builder/service";

export const dynamic = "force-dynamic";

/** GET /api/admin/builders?status=PENDING —— 运营审核列表（F24）。 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));
  if (!user.roles.includes("OPERATOR")) {
    return toResponse(err("仅运营方可查看", DomainError.FORBIDDEN));
  }
  const status = req.nextUrl.searchParams.get("status") ?? undefined;
  return toResponse(await new BuilderService().listForAdmin(status || undefined));
}
