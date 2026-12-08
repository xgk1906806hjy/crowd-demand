import { describe, it, expect, vi, beforeEach } from "vitest";
import { ReviewService, validateReviewInput } from "@/domain/review/service";

vi.mock("@/domain/shared/audit", () => ({ writeAudit: vi.fn().mockResolvedValue({}) }));

function makeDb() {
  const projects = new Map<
    string,
    {
      id: string;
      status: string;
      needId: string;
      need: { requesterId: string };
      proposal: { builderId: string };
    }
  >();
  const reviews: Array<Record<string, unknown>> = [];
  let seq = 0;

  const db = {
    project: {
      findUnique: async ({ where }: { where: { id: string } }) => projects.get(where.id) ?? null,
    },
    review: {
      findUnique: async ({
        where,
      }: {
        where: { projectId_authorId: { projectId: string; authorId: string } };
      }) =>
        reviews.find(
          (r) =>
            r.projectId === where.projectId_authorId.projectId &&
            r.authorId === where.projectId_authorId.authorId,
        ) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: `r${++seq}`, createdAt: new Date(), ...data };
        reviews.push(row);
        return row;
      },
    },
  };

  return { db, projects, reviews };
}

describe("交付后评价（F26）", () => {
  let ctx: ReturnType<typeof makeDb>;
  let service: ReviewService;

  beforeEach(() => {
    ctx = makeDb();
    service = new ReviewService(ctx.db as never);
    ctx.projects.set("pj1", {
      id: "pj1",
      status: "COMPLETED",
      needId: "n1",
      need: { requesterId: "owner" },
      proposal: { builderId: "builder" },
    });
  });

  it("评分必须是 1-5 的整数，正文不超过 500 字", () => {
    expect(validateReviewInput(0, "").ok).toBe(false);
    expect(validateReviewInput(6, "").ok).toBe(false);
    expect(validateReviewInput(4.5, "").ok).toBe(false);
    expect(validateReviewInput(5, "好".repeat(501)).ok).toBe(false);
    const ok = validateReviewInput("5", "  交付符合约定  ");
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.rating).toBe(5);
      expect(ok.comment).toBe("交付符合约定");
    }
  });

  it("项目未完成不能评价", async () => {
    const p = ctx.projects.get("pj1");
    if (p) p.status = "IN_PROGRESS";
    const res = await service.create("owner", "pj1", { rating: 5 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });

  it("需求方评价开发者：方向正确并落库", async () => {
    const res = await service.create("owner", "pj1", { rating: 5, comment: "按期交付" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.direction).toBe("REQUESTER_TO_BUILDER");
    expect(ctx.reviews[0]?.targetId).toBe("builder");
  });

  it("开发者可反向评价需求方", async () => {
    const res = await service.create("builder", "pj1", { rating: 4 });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.direction).toBe("BUILDER_TO_REQUESTER");
    expect(ctx.reviews[0]?.targetId).toBe("owner");
  });

  it("无关用户不能评价，同一人不能重复评价", async () => {
    const stranger = await service.create("stranger", "pj1", { rating: 5 });
    expect(stranger.ok).toBe(false);
    if (!stranger.ok) expect(stranger.code).toBe("FORBIDDEN");

    await service.create("owner", "pj1", { rating: 5 });
    const dup = await service.create("owner", "pj1", { rating: 3 });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe("CONFLICT");
  });
});
