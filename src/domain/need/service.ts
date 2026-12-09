import { KycStatus, NeedStatus, UserRole } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { writeAudit } from "@/domain/shared/audit";
import { ok, err, DomainError, type Result } from "@/domain/shared/result";
import { canTransition, NEED_STATUS_LABEL, isAutoClosable } from "@/domain/need/state-machine";
import { transitionNeedInTx } from "@/domain/need/transition";
import { sweepIdleNeeds, idleDaysLeft, NEED_MAX_IDLE_DAYS } from "@/domain/need/expiry";
import { COMMITMENT_VERSION } from "@/domain/need/commitment";
import { validateAttachments } from "@/lib/uploads";

/** 需求标题/正文长度约束：太短的描述无法让实现方判断能不能接。 */
export const NEED_LIMITS = {
  titleMin: 5,
  titleMax: 60,
  descMin: 30,
  descMax: 5000,
  budgetNoteMax: 500,
  maxAttachments: 9,
  maxDeadlineDays: 365,
} as const;

export interface CreateNeedInput {
  title: string;
  description: string;
  targetAudience?: string | null;
  expectedForm?: string | null;
  attachments?: string[];
  /** 备注（v0.9）：预算 / 报酬说明，自由文本，仅作展示 */
  budgetNote?: string | null;
  /** 期望完成时间 / 征集截止 */
  deadline?: Date | null;
  /** 是否已勾选「平台只做发布展示，交易与本平台无关」的承诺（发布必勾） */
  commitmentAccepted: boolean;
}

export interface NeedCreatedView {
  id: string;
  status: NeedStatus;
  publishedAt: Date | null;
}

function textLength(s: string): number {
  return Array.from(s.trim()).length;
}

export class NeedService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /** 发布需求（F04 / F34）：校验 → 落库 → 记录初始状态日志 → 自动授予需求发起者角色。 */
  async create(
    userId: string,
    input: CreateNeedInput,
    options: { publish?: boolean } = {},
  ): Promise<Result<NeedCreatedView>> {
    const publish = options.publish ?? true;

    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, roles: true, kycStatus: true },
    });
    if (!user) return err("用户不存在", DomainError.NOT_FOUND);

    // F04 依赖 F02：未实名不得发布，防止垃圾需求与虚假信息
    if (user.kycStatus !== KycStatus.VERIFIED) {
      return err("发布需求前需先完成实名认证", DomainError.FORBIDDEN);
    }

    const title = input.title.trim();
    const description = input.description.trim();
    const budgetNote = input.budgetNote?.trim() || null;

    if (textLength(title) < NEED_LIMITS.titleMin || textLength(title) > NEED_LIMITS.titleMax) {
      return err(
        `标题需为 ${NEED_LIMITS.titleMin}-${NEED_LIMITS.titleMax} 个字符`,
        DomainError.VALIDATION,
      );
    }
    if (textLength(description) < NEED_LIMITS.descMin) {
      return err(
        `需求描述至少 ${NEED_LIMITS.descMin} 个字符，写清楚现状、场景和期望，实现方才能判断能不能接`,
        DomainError.VALIDATION,
      );
    }
    if (textLength(description) > NEED_LIMITS.descMax) {
      return err(`需求描述不得超过 ${NEED_LIMITS.descMax} 个字符`, DomainError.VALIDATION);
    }
    if (budgetNote && textLength(budgetNote) > NEED_LIMITS.budgetNoteMax) {
      return err(`备注不得超过 ${NEED_LIMITS.budgetNoteMax} 个字符`, DomainError.VALIDATION);
    }

    // 发布必须勾选承诺：平台只做发布展示，交易与平台无关
    if (publish && !input.commitmentAccepted) {
      return err("发布前需勾选并确认平台免责承诺", DomainError.VALIDATION);
    }

    const attachments = input.attachments ?? [];
    const attachmentError = validateAttachments(attachments, NEED_LIMITS.maxAttachments);
    if (attachmentError) {
      return err(attachmentError, DomainError.VALIDATION);
    }

    const deadline = input.deadline ?? null;
    if (deadline) {
      if (Number.isNaN(deadline.getTime())) {
        return err("截止时间格式不正确", DomainError.VALIDATION);
      }
      if (deadline.getTime() <= Date.now()) {
        return err("截止时间必须晚于当前时间", DomainError.VALIDATION);
      }
      const maxDeadline = Date.now() + NEED_LIMITS.maxDeadlineDays * 24 * 3600 * 1000;
      if (deadline.getTime() > maxDeadline) {
        return err(`截止时间不得超过 ${NEED_LIMITS.maxDeadlineDays} 天`, DomainError.VALIDATION);
      }
    }

    const now = new Date();
    const status = publish ? NeedStatus.COLLECTING : NeedStatus.DRAFT;

    const need = await this.db.need.create({
      data: {
        requesterId: userId,
        title,
        description,
        targetAudience: input.targetAudience?.trim() || null,
        expectedForm: input.expectedForm?.trim() || null,
        attachments,
        status,
        budgetNote,
        commitmentAcceptedAt: input.commitmentAccepted ? now : null,
        commitmentVersion: input.commitmentAccepted ? COMMITMENT_VERSION : null,
        deadline,
        publishedAt: publish ? now : null,
        // F35：发布即视为一次生命周期变化，展示有效期从此刻起算
        lastActivityAt: now,
      },
      select: { id: true, status: true, publishedAt: true },
    });

    await this.db.needStatusLog.create({
      data: {
        needId: need.id,
        fromStatus: publish ? NeedStatus.DRAFT : null,
        toStatus: status,
        reason: publish ? "发布需求" : "创建草稿",
        actorId: userId,
      },
    });

    // 发布即成为需求发起者（幂等，不重复写）
    if (!user.roles.includes(UserRole.REQUESTER)) {
      await this.db.user.update({
        where: { id: userId },
        data: { roles: [...user.roles, UserRole.REQUESTER] },
      });
    }

    await writeAudit({
      action: "NEED",
      actorId: userId,
      target: `need:${need.id}`,
      detail: {
        event: publish ? "NEED_PUBLISHED" : "NEED_DRAFTED",
        status,
        commitmentVersion: input.commitmentAccepted ? COMMITMENT_VERSION : null,
      },
    });

    return ok({
      id: need.id,
      status: need.status,
      publishedAt: need.publishedAt,
    });
  }

  /**
   * 状态流转（F06）：所有状态变更唯一入口，必须写 NeedStatusLog。
   *
   * v1.0（F35）：发起者可以自己执行状态机允许的任意流转（含重新打开），
   * 每次流转都会把 30 天展示有效期重新起算。
   */
  async transition(
    userId: string,
    needId: string,
    to: NeedStatus,
    reason?: string,
  ): Promise<Result<{ id: string; status: NeedStatus }>> {
    // 先做一次到期兜底扫描：避免「已过期但还没被 cron 关掉」的需求被这次操作续命
    await sweepIdleNeeds({ db: this.db });

    const need = await this.db.need.findUnique({
      where: { id: needId },
      select: { id: true, status: true, requesterId: true, publishedAt: true },
    });
    if (!need) return err("需求不存在", DomainError.NOT_FOUND);

    const actor = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, roles: true },
    });
    if (!actor) return err("用户不存在", DomainError.NOT_FOUND);

    // 先判状态机：终态 / 历史状态没有出边，任何人（含运营）都不可流转 → 409。
    // 顺序很重要：若先判角色，终态会返回 403，把「状态不允许」误报成「你没权限」。
    if (!canTransition(need.status, to)) {
      return err(
        `不允许从「${NEED_STATUS_LABEL[need.status]}」流转到「${NEED_STATUS_LABEL[to]}」`,
        DomainError.INVALID_STATE,
      );
    }

    const isOperator = actor.roles.includes(UserRole.OPERATOR);
    if (!isOperator && need.requesterId !== userId) {
      return err("无权操作该需求", DomainError.FORBIDDEN);
    }

    const extra: { publishedAt?: Date } = {};
    if (to === NeedStatus.COLLECTING && !need.publishedAt) {
      extra.publishedAt = new Date();
    }

    const moved = await this.db.$transaction((tx) =>
      transitionNeedInTx(tx, {
        needId,
        from: need.status,
        to,
        reason: reason?.trim() || null,
        actorId: userId,
        extra,
      }),
    );
    if (!moved) {
      // 并发下被他人抢先流转：让用户刷新后看到最新状态
      return err("需求状态已变化，请刷新后重试", DomainError.CONFLICT);
    }

    await writeAudit({
      action: "NEED",
      actorId: userId,
      target: `need:${needId}`,
      detail: {
        event: to === NeedStatus.COLLECTING && need.status === NeedStatus.CLOSED
          ? "NEED_REOPENED"
          : "NEED_TRANSITION",
        from: need.status,
        to,
      },
    });

    return ok({ id: needId, status: to });
  }

  /** 我的需求（控制台），按创建时间倒序。 */
  async listMine(
    userId: string,
    options: { page?: number; pageSize?: number } = {},
  ): Promise<Result<{ items: Array<Record<string, unknown>>; total: number }>> {
    const page = Math.max(1, options.page ?? 1);
    const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 20));

    await sweepIdleNeeds({ db: this.db });

    const where = { requesterId: userId };
    const [rows, total] = await Promise.all([
      this.db.need.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          title: true,
          status: true,
          budgetNote: true,
          publishedAt: true,
          lastActivityAt: true,
          createdAt: true,
          _count: { select: { proposals: true } },
        },
      }),
      this.db.need.count({ where }),
    ]);

    return ok({
      items: rows.map((r) => ({
        id: r.id,
        title: r.title,
        status: r.status,
        statusLabel: NEED_STATUS_LABEL[r.status],
        budgetNote: r.budgetNote,
        proposalCount: r._count.proposals,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        lastActivityAt: r.lastActivityAt.toISOString(),
        // 距自动关闭还剩几天；非活跃状态（草稿 / 已完成 / 已关闭）为 null
        idleDaysLeft: isAutoClosable(r.status) ? idleDaysLeft(r.lastActivityAt) : null,
        maxIdleDays: NEED_MAX_IDLE_DAYS,
        createdAt: r.createdAt.toISOString(),
      })),
      total,
    });
  }
}
