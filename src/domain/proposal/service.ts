import { NeedStatus, ProposalStatus, UserRole } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { writeAudit } from "@/domain/shared/audit";
import { ok, err, DomainError, type Result } from "@/domain/shared/result";
import { NEED_STATUS_LABEL, isOpenForProposals } from "@/domain/need/state-machine";
import { transitionNeedInTx } from "@/domain/need/transition";
import { sweepIdleNeeds } from "@/domain/need/expiry";
import { validateAttachments } from "@/lib/uploads";

export const PROPOSAL_LIMITS = {
  understandingMin: 30,
  understandingMax: 2000,
  specMin: 50,
  specMax: 10_000,
  durationMin: 1,
  durationMax: 365,
  pastCasesMax: 2000,
  contactMax: 100,
  maxAttachments: 9,
} as const;

export interface SubmitProposalInput {
  understanding: string;
  spec: string;
  /** 预估费用（分，可空）：仅作沟通参考，平台不代收代付 */
  quote?: bigint | null;
  durationDays?: number | null;
  pastCases?: string | null;
  /** 联系方式（可选）：留给需求方线下联系 */
  contact?: string | null;
  /** 附件（可选）：原型图 / 方案文档，仅接受本站上传的文件地址 */
  attachments?: string[];
}

export interface ProposalView {
  id: string;
  builderId: string;
  builderName: string;
  builderReputation: number;
  understanding: string;
  spec: string;
  /** 预估费用（分），未填为 null */
  quote: string | null;
  durationDays: number | null;
  pastCases: string | null;
  contact: string | null;
  attachments: string[];
  status: ProposalStatus;
  createdAt: string;
}

function len(s: string): number {
  return Array.from(s.trim()).length;
}

/** 选中冲突：并发选标时事务回滚用。 */
class SelectionConflict extends Error {}

/** 历史状态下也应征可见（迁移前的旧数据）。 */
const PROPOSAL_VISIBLE_STATUSES: readonly NeedStatus[] = [
  NeedStatus.COLLECTING,
  NeedStatus.IN_PROGRESS,
  NeedStatus.COMPLETED,
  NeedStatus.BIDDING,
  NeedStatus.ACCEPTING,
];

export class ProposalService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /** 提交应征方案（F12）。 */
  async submit(
    builderId: string,
    needId: string,
    input: SubmitProposalInput,
  ): Promise<Result<{ id: string; status: ProposalStatus }>> {
    // 兜底扫描：已到期需求此刻就该是「已关闭」，不应再接受应征
    await sweepIdleNeeds({ db: this.db });

    const user = await this.db.user.findUnique({
      where: { id: builderId },
      select: { id: true },
    });
    if (!user) return err("用户不存在", DomainError.NOT_FOUND);

    const need = await this.db.need.findUnique({
      where: { id: needId },
      select: { id: true, status: true, requesterId: true },
    });
    if (!need) return err("需求不存在", DomainError.NOT_FOUND);
    if (need.requesterId === builderId) {
      return err("不能对自己发布的需求提交应征", DomainError.FORBIDDEN);
    }
    if (!isOpenForProposals(need.status)) {
      return err(
        `当前状态为「${NEED_STATUS_LABEL[need.status]}」，仅征集中可提交应征`,
        DomainError.INVALID_STATE,
      );
    }

    const existing = await this.db.proposal.findUnique({
      where: { needId_builderId: { needId, builderId } },
      select: { id: true },
    });
    if (existing) {
      return err("你已对该需求提交过应征，可在控制台查看", DomainError.CONFLICT);
    }

    const understanding = input.understanding.trim();
    const spec = input.spec.trim();
    const pastCases = input.pastCases?.trim() || null;
    const contact = input.contact?.trim() || null;
    const quote = input.quote ?? null;
    const durationDays = input.durationDays ?? null;
    const attachments = input.attachments ?? [];

    const attachmentError = validateAttachments(attachments, PROPOSAL_LIMITS.maxAttachments);
    if (attachmentError) {
      return err(attachmentError, DomainError.VALIDATION);
    }

    if (
      len(understanding) < PROPOSAL_LIMITS.understandingMin ||
      len(understanding) > PROPOSAL_LIMITS.understandingMax
    ) {
      return err(
        `需求理解需为 ${PROPOSAL_LIMITS.understandingMin}-${PROPOSAL_LIMITS.understandingMax} 字`,
        DomainError.VALIDATION,
      );
    }
    if (len(spec) < PROPOSAL_LIMITS.specMin || len(spec) > PROPOSAL_LIMITS.specMax) {
      return err(
        `实现思路需为 ${PROPOSAL_LIMITS.specMin}-${PROPOSAL_LIMITS.specMax} 字`,
        DomainError.VALIDATION,
      );
    }
    if (pastCases && len(pastCases) > PROPOSAL_LIMITS.pastCasesMax) {
      return err(`过往案例不得超过 ${PROPOSAL_LIMITS.pastCasesMax} 字`, DomainError.VALIDATION);
    }
    if (contact && len(contact) > PROPOSAL_LIMITS.contactMax) {
      return err(`联系方式不得超过 ${PROPOSAL_LIMITS.contactMax} 字`, DomainError.VALIDATION);
    }
    if (quote !== null && quote <= 0n) {
      return err("预估费用需大于 0，留空表示面议", DomainError.VALIDATION);
    }
    if (quote !== null && quote > 100_000_000n) {
      return err("预估费用不得超过 1,000,000 元", DomainError.VALIDATION);
    }
    if (
      durationDays !== null &&
      (!Number.isInteger(durationDays) ||
        durationDays < PROPOSAL_LIMITS.durationMin ||
        durationDays > PROPOSAL_LIMITS.durationMax)
    ) {
      return err(
        `工期需为 ${PROPOSAL_LIMITS.durationMin}-${PROPOSAL_LIMITS.durationMax} 天，留空表示待沟通`,
        DomainError.VALIDATION,
      );
    }

    const proposal = await this.db.proposal.create({
      data: {
        needId,
        builderId,
        understanding,
        spec,
        quote,
        durationDays,
        pastCases,
        contact,
        attachments,
        status: ProposalStatus.SUBMITTED,
      },
      select: { id: true, status: true },
    });

    await writeAudit({
      action: "PROPOSAL",
      actorId: builderId,
      target: `need:${needId}`,
      detail: {
        event: "PROPOSAL_SUBMITTED",
        proposalId: proposal.id,
        quote: quote?.toString() ?? null,
        attachmentCount: attachments.length,
      },
    });

    return ok({ id: proposal.id, status: proposal.status });
  }

  /** 某需求的应征列表（F12/F13）。 */
  async listByNeed(needId: string): Promise<Result<{ items: ProposalView[] }>> {
    const need = await this.db.need.findUnique({
      where: { id: needId },
      select: { id: true, status: true },
    });
    if (!need) return err("需求不存在", DomainError.NOT_FOUND);

    if (!PROPOSAL_VISIBLE_STATUSES.includes(need.status)) {
      return ok({ items: [] });
    }

    const rows = await this.db.proposal.findMany({
      where: { needId },
      orderBy: [{ status: "asc" }, { createdAt: "asc" }],
      select: {
        id: true,
        builderId: true,
        understanding: true,
        spec: true,
        quote: true,
        durationDays: true,
        pastCases: true,
        contact: true,
        attachments: true,
        status: true,
        createdAt: true,
        builder: { select: { nickname: true, reputationScore: true } },
      },
    });

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        builderId: r.builderId,
        builderName: r.builder.nickname ?? "匿名用户",
        builderReputation: r.builder.reputationScore,
        understanding: r.understanding,
        spec: r.spec,
        quote: r.quote?.toString() ?? null,
        durationDays: r.durationDays,
        pastCases: r.pastCases,
        contact: r.contact,
        attachments: r.attachments,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  }

  /** 我的应征（控制台）。 */
  async listMine(builderId: string): Promise<Result<{ items: Array<Record<string, unknown>> }>> {
    const rows = await this.db.proposal.findMany({
      where: { builderId },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        quote: true,
        durationDays: true,
        status: true,
        createdAt: true,
        need: { select: { id: true, title: true, status: true } },
      },
    });

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        quote: r.quote?.toString() ?? null,
        durationDays: r.durationDays,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        needId: r.need.id,
        needTitle: r.need.title,
        needStatus: r.need.status,
      })),
    });
  }

  /**
   * 选定应征（F13）：需求方从应征中选一个，需求进入「对接中」。
   *
   * 平台不生成项目、不托管资金；选定仅表示「需求方愿意与对方进一步沟通」。
   */
  async select(
    actorId: string,
    needId: string,
    proposalId: string,
  ): Promise<Result<{ proposalId: string; status: NeedStatus }>> {
    // 兜底扫描：到期需求先关闭，避免「过期后仍可选定应征」把计时续上
    await sweepIdleNeeds({ db: this.db });

    const [actor, need] = await Promise.all([
      this.db.user.findUnique({ where: { id: actorId }, select: { id: true, roles: true } }),
      this.db.need.findUnique({
        where: { id: needId },
        select: { id: true, status: true, requesterId: true },
      }),
    ]);
    if (!actor) return err("用户不存在", DomainError.NOT_FOUND);
    if (!need) return err("需求不存在", DomainError.NOT_FOUND);

    const isOperator = actor.roles.includes(UserRole.OPERATOR);
    if (!isOperator && need.requesterId !== actorId) {
      return err("只有需求发起者或运营方可以选定应征", DomainError.FORBIDDEN);
    }
    if (!isOpenForProposals(need.status)) {
      return err(
        `当前状态为「${NEED_STATUS_LABEL[need.status]}」，仅征集中可选定应征`,
        DomainError.INVALID_STATE,
      );
    }

    const proposal = await this.db.proposal.findUnique({
      where: { id: proposalId },
      select: { id: true, needId: true, status: true },
    });
    if (!proposal || proposal.needId !== needId) {
      return err("应征不存在", DomainError.NOT_FOUND);
    }
    if (proposal.status !== ProposalStatus.SUBMITTED) {
      return err("该应征当前不可选", DomainError.INVALID_STATE);
    }

    try {
      await this.db.$transaction(async (tx) => {
        await tx.proposal.update({
          where: { id: proposalId },
          data: { status: ProposalStatus.SELECTED },
        });
        await tx.proposal.updateMany({
          where: { needId, id: { not: proposalId }, status: ProposalStatus.SUBMITTED },
          data: { status: ProposalStatus.REJECTED },
        });

        const moved = await transitionNeedInTx(tx, {
          needId,
          from: NeedStatus.COLLECTING,
          to: NeedStatus.IN_PROGRESS,
          reason: "需求方已选定应征，双方可自行联系",
          actorId,
        });
        if (!moved) throw new SelectionConflict();
      });

      await writeAudit({
        action: "PROPOSAL",
        actorId,
        target: `need:${needId}`,
        detail: { event: "PROPOSAL_SELECTED", proposalId },
      });

      return ok({ proposalId, status: NeedStatus.IN_PROGRESS });
    } catch (e) {
      if (e instanceof SelectionConflict) {
        return err("该需求已被选定，请刷新后查看", DomainError.INVALID_STATE);
      }
      throw e;
    }
  }
}
