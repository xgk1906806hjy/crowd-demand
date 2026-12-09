import { NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { toResponse } from "@/lib/api-response";
import { err, DomainError } from "@/domain/shared/result";
import { yuanToCents } from "@/lib/money";
import { ProposalService } from "@/domain/proposal/service";

export const dynamic = "force-dynamic";

/** GET /api/needs/[id]/proposals —— 应征列表（F12/F13）。 */
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return toResponse(await new ProposalService().listByNeed(id));
}

/** POST /api/needs/[id]/proposals —— 提交应征（F12）。 */
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return toResponse(err("请先登录", DomainError.UNAUTHORIZED));

  const { id } = await ctx.params;

  let body: {
    understanding?: unknown;
    spec?: unknown;
    quoteYuan?: unknown;
    durationDays?: unknown;
    pastCases?: unknown;
    contact?: unknown;
    attachments?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return toResponse(err("请求体格式不正确", DomainError.VALIDATION));
  }

  if (typeof body.understanding !== "string" || typeof body.spec !== "string") {
    return toResponse(err("需求理解与实现思路不能为空", DomainError.VALIDATION));
  }

  // 附件只接受站内上传返回的地址，非法值在领域层再校验一次
  const attachments = Array.isArray(body.attachments)
    ? body.attachments.filter((a): a is string => typeof a === "string")
    : [];
  if (Array.isArray(body.attachments) && attachments.length !== body.attachments.length) {
    return toResponse(err("附件格式不正确", DomainError.VALIDATION));
  }

  // 预估费用与工期均为可选项，留空表示面议 / 待沟通
  let quote: bigint | null = null;
  if (body.quoteYuan !== undefined && body.quoteYuan !== null && body.quoteYuan !== "") {
    try {
      quote = yuanToCents(body.quoteYuan as string | number);
    } catch {
      return toResponse(err("预估费用格式不正确，最多两位小数", DomainError.VALIDATION));
    }
  }

  let durationDays: number | null = null;
  if (body.durationDays !== undefined && body.durationDays !== null && body.durationDays !== "") {
    durationDays = Number(body.durationDays);
  }

  const result = await new ProposalService().submit(session.userId, id, {
    understanding: body.understanding,
    spec: body.spec,
    quote,
    durationDays,
    pastCases: typeof body.pastCases === "string" ? body.pastCases : null,
    contact: typeof body.contact === "string" ? body.contact : null,
    attachments,
  });

  return toResponse(result);
}
