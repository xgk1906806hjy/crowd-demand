import { NeedStatus } from "@prisma/client";

/**
 * 需求生命周期状态机（F06 / F34 / F35）—— 全项目唯一的流转真相来源。
 *
 * v0.9 回归需求本身：不再区分无偿 / 众筹 / 悬赏，只有一条主线：
 *   草稿 → 征集中 → 对接中 → 已完成
 *                ↘ 已关闭 ↗（发起者可自行重新打开）
 *
 * v1.0（F35）：已关闭不再是终态——发起者可以重新打开回到「征集中」，
 * 重新打开会刷新 30 天展示有效期。
 *
 * 资金相关状态（PLEDGING / BIDDING / ACCEPTING / FAILED / REFUNDED）仅为
 * 历史数据兼容保留，不再产生新流转，展示层统一映射为当前语义。
 *
 * UI 与接口层禁止自行判断状态，一律调用本模块。
 */
export const NEED_TRANSITIONS: Readonly<Record<NeedStatus, readonly NeedStatus[]>> = {
  [NeedStatus.DRAFT]: [NeedStatus.COLLECTING],
  [NeedStatus.COLLECTING]: [NeedStatus.IN_PROGRESS, NeedStatus.CLOSED],
  [NeedStatus.IN_PROGRESS]: [NeedStatus.COMPLETED, NeedStatus.CLOSED],
  [NeedStatus.COMPLETED]: [],
  // 已关闭可重新打开：回到征集中，展示有效期重新起算（F35）
  [NeedStatus.CLOSED]: [NeedStatus.COLLECTING],
  // 以下为历史状态：只读，不再流转
  [NeedStatus.PLEDGING]: [],
  [NeedStatus.BIDDING]: [],
  [NeedStatus.ACCEPTING]: [],
  [NeedStatus.FAILED]: [],
  [NeedStatus.REFUNDED]: [],
};

/**
 * 状态中文名。历史状态统一映射到当前语义，页面不再出现「众筹 / 悬赏」等旧词。
 */
export const NEED_STATUS_LABEL: Readonly<Record<NeedStatus, string>> = {
  [NeedStatus.DRAFT]: "草稿",
  [NeedStatus.COLLECTING]: "征集中",
  [NeedStatus.IN_PROGRESS]: "对接中",
  [NeedStatus.COMPLETED]: "已完成",
  [NeedStatus.CLOSED]: "已关闭",
  [NeedStatus.PLEDGING]: "征集中",
  [NeedStatus.BIDDING]: "征集中",
  [NeedStatus.ACCEPTING]: "对接中",
  [NeedStatus.FAILED]: "已关闭",
  [NeedStatus.REFUNDED]: "已关闭",
};

/** 状态对应的展示色（Tailwind 类）。 */
export const NEED_STATUS_TONE: Readonly<Record<NeedStatus, string>> = {
  [NeedStatus.DRAFT]: "bg-slate-100 text-slate-600",
  [NeedStatus.COLLECTING]: "bg-blue-50 text-blue-700",
  [NeedStatus.IN_PROGRESS]: "bg-emerald-50 text-emerald-700",
  [NeedStatus.COMPLETED]: "bg-green-50 text-green-700",
  [NeedStatus.CLOSED]: "bg-slate-100 text-slate-500",
  [NeedStatus.PLEDGING]: "bg-blue-50 text-blue-700",
  [NeedStatus.BIDDING]: "bg-blue-50 text-blue-700",
  [NeedStatus.ACCEPTING]: "bg-emerald-50 text-emerald-700",
  [NeedStatus.FAILED]: "bg-slate-100 text-slate-500",
  [NeedStatus.REFUNDED]: "bg-slate-100 text-slate-500",
};

/** 是否允许从 from 流转到 to。 */
export function canTransition(from: NeedStatus, to: NeedStatus): boolean {
  return NEED_TRANSITIONS[from].includes(to);
}

/** 终态：不可再流转（已完成 + 五个历史状态）。已关闭可重新打开，不算终态。 */
export function isTerminal(status: NeedStatus): boolean {
  return NEED_TRANSITIONS[status].length === 0;
}

/** 是否对外可见（草稿不可见）。 */
export function isPubliclyVisible(status: NeedStatus): boolean {
  return status !== NeedStatus.DRAFT;
}

/** 是否可提交应征方案：仅征集中。 */
export function isOpenForProposals(status: NeedStatus): boolean {
  return status === NeedStatus.COLLECTING;
}

/**
 * 会被「30 天无变化自动关闭」波及的状态（F35）。
 * 草稿本来就不对外展示，已完成是终态，两者都不参与自动关闭。
 */
export const AUTO_CLOSABLE_STATUSES: readonly NeedStatus[] = [
  NeedStatus.COLLECTING,
  NeedStatus.IN_PROGRESS,
];

/** 该状态是否参与自动关闭。 */
export function isAutoClosable(status: NeedStatus): boolean {
  return AUTO_CLOSABLE_STATUSES.includes(status);
}

/** 是否可由发起者重新打开（仅「已关闭」）。 */
export function isReopenable(status: NeedStatus): boolean {
  return canTransition(status, NeedStatus.COLLECTING);
}

/** 平台进行中状态集合（列表默认展示口径）。 */
export const ACTIVE_STATUSES: readonly NeedStatus[] = [
  NeedStatus.COLLECTING,
  NeedStatus.IN_PROGRESS,
  NeedStatus.PLEDGING,
  NeedStatus.BIDDING,
  NeedStatus.ACCEPTING,
];

/** 列表筛选项（值与中文名）。 */
export const NEED_FILTERS: readonly { value: string; label: string }[] = [
  { value: "ALL", label: "全部" },
  { value: NeedStatus.COLLECTING, label: "征集中" },
  { value: NeedStatus.IN_PROGRESS, label: "对接中" },
  { value: NeedStatus.COMPLETED, label: "已完成" },
  { value: NeedStatus.CLOSED, label: "已关闭" },
];
