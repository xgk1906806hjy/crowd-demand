import { UserRole } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { writeAudit } from "@/domain/shared/audit";
import { ok, err, DomainError, type Result } from "@/domain/shared/result";
import {
  normalizeProfileInput,
  normalizeUrl,
  VERIFY_STATUS_LABEL,
  type ProfileInput,
} from "@/domain/builder/profile";

export interface BuilderProfileView {
  id: string;
  userId: string;
  nickname: string;
  headline: string | null;
  bio: string | null;
  skills: string[];
  portfolioUrl: string | null;
  verifiedStatus: string;
  statusLabel: string;
  reviewNote: string | null;
  items: Array<{
    id: string;
    title: string;
    description: string | null;
    url: string | null;
    imageUrl: string | null;
  }>;
}

export interface PublicBuilderCard {
  userId: string;
  nickname: string;
  headline: string | null;
  skills: string[];
  verified: boolean;
  completedProjects: number;
}

/**
 * 开发者认证与作品集（F24）。
 *
 * - 资料自助填写，创建/修改后进入 PENDING，由运营审核；
 * - 审核只校验资料真实性，不构成平台对交付能力的担保；
 * - 已认证资料被修改后重新进入待审核，避免"先认证后换内容"。
 */
export class BuilderService {
  constructor(private readonly db: typeof prisma = prisma) {}

  async upsert(userId: string, input: ProfileInput): Promise<Result<{ id: string; verifiedStatus: string }>> {
    const normalized = normalizeProfileInput(input);
    if (!normalized.ok) return err(normalized.error, DomainError.VALIDATION);
    const value = normalized.value;

    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) return err("用户不存在", DomainError.NOT_FOUND);

    const existing = await this.db.builderProfile.findUnique({
      where: { userId },
      select: { id: true, verifiedStatus: true },
    });

    const profile = await this.db.$transaction(async (tx) => {
      if (!existing) {
        return tx.builderProfile.create({
          data: {
            userId,
            headline: value.headline,
            bio: value.bio,
            skills: value.skills,
            portfolioUrl: value.portfolioUrl,
            verifiedStatus: "PENDING",
            items: { create: value.items.map((item, index) => ({ ...item, sort: index })) },
          },
          select: { id: true, verifiedStatus: true },
        });
      }

      await tx.portfolioItem.deleteMany({ where: { profileId: existing.id } });
      return tx.builderProfile.update({
        where: { id: existing.id },
        data: {
          headline: value.headline,
          bio: value.bio,
          skills: value.skills,
          portfolioUrl: value.portfolioUrl,
          // 内容变更后一律重新审核，已认证也不例外
          verifiedStatus: "PENDING",
          reviewNote: null,
          reviewedAt: null,
          items: { create: value.items.map((item, index) => ({ ...item, sort: index })) },
        },
        select: { id: true, verifiedStatus: true },
      });
    });

    await writeAudit({
      action: "ROLE",
      actorId: userId,
      target: `builder:${profile.id}`,
      detail: {
        event: existing ? "BUILDER_PROFILE_UPDATED" : "BUILDER_PROFILE_CREATED",
        skills: value.skills.length,
        items: value.items.length,
      },
    });

    return ok(profile);
  }

  async getMine(userId: string): Promise<Result<BuilderProfileView | null>> {
    const profile = await this.db.builderProfile.findUnique({
      where: { userId },
      select: {
        id: true,
        userId: true,
        headline: true,
        bio: true,
        skills: true,
        portfolioUrl: true,
        verifiedStatus: true,
        reviewNote: true,
        items: {
          orderBy: { sort: "asc" },
          select: { id: true, title: true, description: true, url: true, imageUrl: true },
        },
        user: { select: { nickname: true } },
      },
    });
    if (!profile) return ok(null);
    return ok(toView(profile));
  }

  /** 详情页方案卡片用：批量取公开资料（仅展示已认证徽标）。 */
  async publicCards(userIds: string[]): Promise<Record<string, PublicBuilderCard>> {
    const ids = [...new Set(userIds.filter(Boolean))];
    if (ids.length === 0) return {};

    const [profiles, completed] = await Promise.all([
      this.db.builderProfile.findMany({
        where: { userId: { in: ids } },
        select: {
          userId: true,
          headline: true,
          skills: true,
          verifiedStatus: true,
          user: { select: { nickname: true } },
        },
      }),
      this.db.project.groupBy({
        by: ["proposalId"],
        where: { status: "COMPLETED" },
        _count: { _all: true },
      }),
    ]);

    // 完成项目数按开发者聚合（project → proposal.builderId）
    const proposals = await this.db.proposal.findMany({
      where: { builderId: { in: ids } },
      select: { id: true, builderId: true },
    });
    const builderByProposal = new Map(proposals.map((p) => [p.id, p.builderId]));
    const completedByBuilder = new Map<string, number>();
    for (const row of completed) {
      const builderId = builderByProposal.get(row.proposalId);
      if (!builderId) continue;
      completedByBuilder.set(builderId, (completedByBuilder.get(builderId) ?? 0) + row._count._all);
    }

    const out: Record<string, PublicBuilderCard> = {};
    for (const p of profiles) {
      out[p.userId] = {
        userId: p.userId,
        nickname: p.user.nickname ?? "匿名开发者",
        headline: p.headline,
        skills: p.skills,
        verified: p.verifiedStatus === "VERIFIED",
        completedProjects: completedByBuilder.get(p.userId) ?? 0,
      };
    }
    return out;
  }

  async listForAdmin(status?: string): Promise<Result<BuilderProfileView[]>> {
    const rows = await this.db.builderProfile.findMany({
      where: status ? { verifiedStatus: status } : undefined,
      orderBy: { updatedAt: "desc" },
      take: 100,
      select: {
        id: true,
        userId: true,
        headline: true,
        bio: true,
        skills: true,
        portfolioUrl: true,
        verifiedStatus: true,
        reviewNote: true,
        items: {
          orderBy: { sort: "asc" },
          select: { id: true, title: true, description: true, url: true, imageUrl: true },
        },
        user: { select: { nickname: true } },
      },
    });
    return ok(rows.map(toView));
  }

  async review(
    operatorId: string,
    profileId: string,
    decision: "VERIFIED" | "REJECTED",
    note?: string,
  ): Promise<Result<{ verifiedStatus: string }>> {
    const operator = await this.db.user.findUnique({
      where: { id: operatorId },
      select: { roles: true },
    });
    if (!operator?.roles.includes(UserRole.OPERATOR)) {
      return err("仅运营方可审核开发者资料", DomainError.FORBIDDEN);
    }
    if (decision !== "VERIFIED" && decision !== "REJECTED") {
      return err("审核结论不合法", DomainError.VALIDATION);
    }
    const profile = await this.db.builderProfile.findUnique({
      where: { id: profileId },
      select: { id: true, userId: true },
    });
    if (!profile) return err("资料不存在", DomainError.NOT_FOUND);

    await this.db.builderProfile.update({
      where: { id: profileId },
      data: {
        verifiedStatus: decision,
        reviewNote: note?.trim() || null,
        reviewedAt: new Date(),
      },
    });

    await writeAudit({
      action: "ROLE",
      actorId: operatorId,
      target: `builder:${profileId}`,
      detail: { event: "BUILDER_REVIEWED", decision, userId: profile.userId },
    });

    return ok({ verifiedStatus: decision });
  }
}

function toView(p: {
  id: string;
  userId: string;
  headline: string | null;
  bio: string | null;
  skills: string[];
  portfolioUrl: string | null;
  verifiedStatus: string;
  reviewNote: string | null;
  items: Array<{
    id: string;
    title: string;
    description: string | null;
    url: string | null;
    imageUrl: string | null;
  }>;
  user: { nickname: string | null };
}): BuilderProfileView {
  return {
    id: p.id,
    userId: p.userId,
    nickname: p.user.nickname ?? "未设置昵称",
    headline: p.headline,
    bio: p.bio,
    skills: p.skills,
    portfolioUrl: normalizeUrl(p.portfolioUrl) || null,
    verifiedStatus: p.verifiedStatus,
    statusLabel: VERIFY_STATUS_LABEL[p.verifiedStatus] ?? p.verifiedStatus,
    reviewNote: p.reviewNote,
    items: p.items,
  };
}
