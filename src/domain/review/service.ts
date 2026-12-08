import { prisma } from "@/infrastructure/prisma/client";
import { writeAudit } from "@/domain/shared/audit";
import { ok, err, DomainError, type Result } from "@/domain/shared/result";

/**
 * 交付后双向评价（F26）。
 *
 * - 只有项目状态为 COMPLETED 才能评价，且需求方/开发者各一次（唯一约束兜底）；
 * - 评价只针对本次交付，不允许匿名攻击，不展示联系方式；
 * - 退款率与平均分作为公开信号，不做「好评返现」类激励（合规红线）。
 */
export const REVIEW_LIMITS = {
  ratingMin: 1,
  ratingMax: 5,
  commentMax: 500,
} as const;

export type ReviewDirection = "REQUESTER_TO_BUILDER" | "BUILDER_TO_REQUESTER";

export interface ReviewView {
  id: string;
  rating: number;
  comment: string | null;
  direction: string;
  authorName: string;
  createdAt: string;
}

export interface ReviewStats {
  avgRating: number | null;
  reviewCount: number;
  completedProjects: number;
  refundedProjects: number;
  refundRate: number;
}

export type ReviewInputResult =
  | { ok: true; rating: number; comment: string }
  | { ok: false; error: string };

/** 评价输入校验（纯函数）：1-5 整数分，正文 ≤500 字。 */
export function validateReviewInput(rating: unknown, comment: unknown): ReviewInputResult {
  const value = Number(rating);
  if (
    !Number.isInteger(value) ||
    value < REVIEW_LIMITS.ratingMin ||
    value > REVIEW_LIMITS.ratingMax
  ) {
    return { ok: false, error: "评分需为 1-5 的整数" };
  }
  const text = typeof comment === "string" ? comment.trim() : "";
  if (Array.from(text).length > REVIEW_LIMITS.commentMax) {
    return { ok: false, error: `评价内容不得超过 ${REVIEW_LIMITS.commentMax} 字` };
  }
  return { ok: true, rating: value, comment: text };
}

export class ReviewService {
  constructor(private readonly db: typeof prisma = prisma) {}

  async create(
    authorId: string,
    projectId: string,
    input: { rating: unknown; comment?: unknown },
  ): Promise<Result<{ id: string; direction: ReviewDirection; rating: number }>> {
    const validated = validateReviewInput(input.rating, input.comment);
    if (!validated.ok) return err(validated.error, DomainError.VALIDATION);
    const { rating, comment } = validated;

    const project = await this.db.project.findUnique({
      where: { id: projectId },
      select: {
        id: true,
        status: true,
        needId: true,
        need: { select: { requesterId: true } },
        proposal: { select: { builderId: true } },
      },
    });
    if (!project) return err("项目不存在", DomainError.NOT_FOUND);
    if (project.status !== "COMPLETED") {
      return err("项目完成后才能评价", DomainError.INVALID_STATE);
    }

    const requesterId = project.need.requesterId;
    const builderId = project.proposal.builderId;
    let direction: ReviewDirection;
    let targetId: string;
    if (authorId === requesterId) {
      direction = "REQUESTER_TO_BUILDER";
      targetId = builderId;
    } else if (authorId === builderId) {
      direction = "BUILDER_TO_REQUESTER";
      targetId = requesterId;
    } else {
      return err("只有该项目的需求方与开发者可以评价", DomainError.FORBIDDEN);
    }

    const existing = await this.db.review.findUnique({
      where: { projectId_authorId: { projectId, authorId } },
      select: { id: true },
    });
    if (existing) return err("你已评价过该项目", DomainError.CONFLICT);

    const review = await this.db.review.create({
      data: {
        projectId,
        needId: project.needId,
        authorId,
        targetId,
        direction,
        rating,
        comment: comment || null,
      },
      select: { id: true },
    });

    await writeAudit({
      action: "PAYOUT",
      actorId: authorId,
      target: `project:${projectId}`,
      detail: { event: "PROJECT_REVIEWED", direction, rating },
    });

    return ok({ id: review.id, direction, rating });
  }

  async listByNeed(needId: string): Promise<Result<{ items: ReviewView[]; avgRating: number | null }>> {
    const rows = await this.db.review.findMany({
      where: { needId },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: {
        id: true,
        rating: true,
        comment: true,
        direction: true,
        createdAt: true,
        author: { select: { nickname: true } },
      },
    });

    const items = rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      direction: r.direction,
      authorName: r.author.nickname ?? "匿名用户",
      createdAt: r.createdAt.toISOString(),
    }));
    const avgRating =
      items.length === 0 ? null : items.reduce((sum, r) => sum + r.rating, 0) / items.length;
    return ok({ items, avgRating });
  }

  async hasReviewed(projectId: string, authorId: string): Promise<boolean> {
    const row = await this.db.review.findUnique({
      where: { projectId_authorId: { projectId, authorId } },
      select: { id: true },
    });
    return row != null;
  }

  /** 开发者公开信号：平均分、评价数、完成/退款项目数（退款率）。 */
  async stats(userId: string): Promise<Result<ReviewStats>> {
    const builderFilter = { proposal: { builderId: userId } };
    const [agg, reviewCount, completedProjects, refundedProjects] = await Promise.all([
      this.db.review.aggregate({ where: { targetId: userId }, _avg: { rating: true } }),
      this.db.review.count({ where: { targetId: userId } }),
      this.db.project.count({ where: { ...builderFilter, status: "COMPLETED" } }),
      this.db.project.count({ where: { ...builderFilter, status: "REFUNDED" } }),
    ]);
    const total = completedProjects + refundedProjects;
    return ok({
      avgRating: agg._avg.rating ?? null,
      reviewCount,
      completedProjects,
      refundedProjects,
      refundRate: total === 0 ? 0 : refundedProjects / total,
    });
  }
}
