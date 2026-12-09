import { KycStatus, NeedStatus, type Prisma } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { ok, err, DomainError, type Result } from "@/domain/shared/result";
import {
  NEED_STATUS_LABEL,
  isOpenForProposals,
  isPubliclyVisible,
  isAutoClosable,
} from "@/domain/need/state-machine";
import {
  sweepIdleNeeds,
  idleDaysLeft,
  autoCloseAt,
  NEED_MAX_IDLE_DAYS,
} from "@/domain/need/expiry";
import { buildRequesterActions, type NeedActionView } from "@/domain/need/actions";

/** 榜单排序口径（F08 / F34）：按应征热度、发布时间、截止时间。 */
export const NEED_SORTS = ["hot", "latest", "deadline"] as const;
export type NeedSort = (typeof NEED_SORTS)[number];

export const SORT_LABEL: Readonly<Record<NeedSort, string>> = {
  hot: "应征最多",
  latest: "最新发布",
  deadline: "即将截止",
};

export function normalizeSort(raw: string | null | undefined): NeedSort {
  return (NEED_SORTS as readonly string[]).includes(raw ?? "") ? (raw as NeedSort) : "hot";
}

/** 排序规则集中定义，禁止在页面里拼 orderBy。 */
export function buildNeedOrderBy(sort: NeedSort): Prisma.NeedOrderByWithRelationInput[] {
  switch (sort) {
    case "latest":
      return [{ publishedAt: "desc" }, { id: "asc" }];
    case "deadline":
      return [{ deadline: "asc" }, { publishedAt: "desc" }, { id: "asc" }];
    case "hot":
    default:
      return [{ proposals: { _count: "desc" } }, { publishedAt: "desc" }, { id: "asc" }];
  }
}

export interface NeedListQuery {
  sort?: string | null;
  status?: string | null;
  keyword?: string | null;
  page?: number;
  pageSize?: number;
}

export interface NeedListItemView {
  id: string;
  title: string;
  summary: string;
  status: NeedStatus;
  statusLabel: string;
  /** 备注（预算 / 报酬说明），无则为 null */
  budgetNote: string | null;
  /** 已收到的应征方案数 */
  proposalCount: number;
  deadline: string | null;
  publishedAt: string | null;
  /** 最后一次生命周期变化时间（F35） */
  lastActivityAt: string;
  /** 距自动关闭还剩几天；非活跃状态为 null */
  idleDaysLeft: number | null;
  requesterName: string;
}

export interface NeedDetailView extends NeedListItemView {
  description: string;
  targetAudience: string | null;
  expectedForm: string | null;
  attachments: string[];
  /** 承诺勾选时间，用于详情页展示「已确认平台免责承诺」 */
  commitmentAcceptedAt: string | null;
  createdAt: string;
  requesterId: string;
  /** 展示有效期：最长展示天数与自动关闭时间（F35） */
  maxIdleDays: number;
  autoCloseAt: string | null;
  /** 发起者当前可执行的生命周期动作（服务端按状态机算好，UI 只渲染） */
  actions: NeedActionView[];
  statusLogs: Array<{
    id: string;
    fromStatus: NeedStatus | null;
    toStatus: NeedStatus;
    reason: string | null;
    createdAt: string;
  }>;
  viewer: {
    loggedIn: boolean;
    isRequester: boolean;
    kycVerified: boolean;
    hasProposed: boolean;
    canPropose: boolean;
  };
}

function toSummary(description: string, max = 110): string {
  const flat = description.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`;
}

function toListItem(n: {
  id: string;
  title: string;
  description: string;
  status: NeedStatus;
  budgetNote: string | null;
  deadline: Date | null;
  publishedAt: Date | null;
  lastActivityAt: Date;
  requester: { nickname: string | null };
  _count: { proposals: number };
}): NeedListItemView {
  return {
    id: n.id,
    title: n.title,
    summary: toSummary(n.description),
    status: n.status,
    statusLabel: NEED_STATUS_LABEL[n.status],
    budgetNote: n.budgetNote,
    proposalCount: n._count.proposals,
    deadline: n.deadline?.toISOString() ?? null,
    publishedAt: n.publishedAt?.toISOString() ?? null,
    lastActivityAt: n.lastActivityAt.toISOString(),
    idleDaysLeft: isAutoClosable(n.status) ? idleDaysLeft(n.lastActivityAt) : null,
    // 昵称脱敏由 F01 未设置昵称时回退，不暴露手机号
    requesterName: n.requester.nickname ?? "匿名用户",
  };
}

export class NeedQueryService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /** 需求列表（F05）与榜单（F08）。 */
  async list(
    query: NeedListQuery = {},
  ): Promise<Result<{ items: NeedListItemView[]; total: number; page: number; pageSize: number }>> {
    const sort = normalizeSort(query.sort);
    const page = Math.max(1, Math.floor(query.page ?? 1));
    const pageSize = Math.min(50, Math.max(1, Math.floor(query.pageSize ?? 12)));

    const statusFilter = query.status?.trim().toUpperCase() ?? null;
    if (statusFilter && statusFilter !== "ALL" && !(statusFilter in NeedStatus)) {
      return err("不支持的状态筛选条件", DomainError.VALIDATION);
    }

    const where: Prisma.NeedWhereInput = {
      status:
        statusFilter && statusFilter !== "ALL" ? (statusFilter as NeedStatus) : { not: NeedStatus.DRAFT },
    };

    const keyword = query.keyword?.trim();
    if (keyword) {
      if (keyword.length > 50) {
        return err("搜索关键词过长", DomainError.VALIDATION);
      }
      where.OR = [
        { title: { contains: keyword, mode: "insensitive" } },
        { description: { contains: keyword, mode: "insensitive" } },
      ];
    }

    // 兜底扫描：把已到期但还没被 cron 关闭的需求收口，列表不会长期挂着僵尸需求
    await sweepIdleNeeds({ db: this.db });

    const [rows, total] = await Promise.all([
      this.db.need.findMany({
        where,
        orderBy: buildNeedOrderBy(sort),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          title: true,
          description: true,
          status: true,
          budgetNote: true,
          deadline: true,
          publishedAt: true,
          lastActivityAt: true,
          requester: { select: { nickname: true } },
          _count: { select: { proposals: true } },
        },
      }),
      this.db.need.count({ where }),
    ]);

    return ok({ items: rows.map(toListItem), total, page, pageSize });
  }

  /** 首页榜单（F08）：按给定口径取前 N 条。 */
  async top(sort: NeedSort, limit = 6): Promise<NeedListItemView[]> {
    const res = await this.list({ sort, pageSize: limit, status: "ALL" });
    return res.ok ? res.value.items : [];
  }

  /** 需求详情（F05）。草稿仅发起者可见。 */
  async detail(needId: string, viewerId?: string | null): Promise<Result<NeedDetailView>> {
    // 兜底扫描：详情页看到的状态必须是最新（到期需求此刻就该是「已关闭」）
    await sweepIdleNeeds({ db: this.db });

    const need = await this.db.need.findUnique({
      where: { id: needId },
      select: {
        id: true,
        title: true,
        description: true,
        targetAudience: true,
        expectedForm: true,
        attachments: true,
        status: true,
        budgetNote: true,
        commitmentAcceptedAt: true,
        deadline: true,
        publishedAt: true,
        lastActivityAt: true,
        createdAt: true,
        requesterId: true,
        requester: { select: { nickname: true } },
        _count: { select: { proposals: true } },
        statusLogs: {
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { id: true, fromStatus: true, toStatus: true, reason: true, createdAt: true },
        },
      },
    });

    if (!need) return err("需求不存在", DomainError.NOT_FOUND);

    const isRequester = viewerId != null && viewerId === need.requesterId;
    if (!isPubliclyVisible(need.status) && !isRequester) {
      return err("需求不存在", DomainError.NOT_FOUND);
    }

    let kycVerified = false;
    let hasProposed = false;
    if (viewerId) {
      const [user, proposal] = await Promise.all([
        this.db.user.findUnique({
          where: { id: viewerId },
          select: { kycStatus: true },
        }),
        this.db.proposal.findUnique({
          where: { needId_builderId: { needId, builderId: viewerId } },
          select: { id: true },
        }),
      ]);
      kycVerified = user?.kycStatus === KycStatus.VERIFIED;
      hasProposed = proposal !== null;
    }

    const base = toListItem(need);
    return ok({
      ...base,
      description: need.description,
      targetAudience: need.targetAudience,
      expectedForm: need.expectedForm,
      attachments: need.attachments,
      commitmentAcceptedAt: need.commitmentAcceptedAt?.toISOString() ?? null,
      createdAt: need.createdAt.toISOString(),
      requesterId: need.requesterId,
      maxIdleDays: NEED_MAX_IDLE_DAYS,
      autoCloseAt: isAutoClosable(need.status)
        ? autoCloseAt(need.lastActivityAt).toISOString()
        : null,
      actions: isRequester ? buildRequesterActions(need.status) : [],
      statusLogs: need.statusLogs.map((l) => ({
        id: l.id,
        fromStatus: l.fromStatus,
        toStatus: l.toStatus,
        reason: l.reason,
        createdAt: l.createdAt.toISOString(),
      })),
      viewer: {
        loggedIn: viewerId != null,
        isRequester,
        kycVerified,
        hasProposed,
        canPropose:
          viewerId != null && !isRequester && !hasProposed && isOpenForProposals(need.status),
      },
    });
  }
}
