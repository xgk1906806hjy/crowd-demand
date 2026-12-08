/**
 * 运营数据看板（F27 / F34）—— 纯计算 + 只读聚合。
 *
 * v0.9 口径：不再看资金转化，改看需求本身的流转效率：
 *   发布 → 收到应征 → 选定对接 → 完成
 * 只用于衡量「需求能不能被看见、能不能对上人」，不涉及任何收益承诺。
 */

export interface FunnelInput {
  /** 已发布需求数（不含草稿） */
  needsTotal: number;
  /** 至少收到 1 份应征的需求数 */
  needsWithProposals: number;
  /** 进入对接中或已完成的需求数 */
  needsMatched: number;
  /** 已完成的需求数 */
  needsCompleted: number;
}

export interface FunnelMetrics {
  /** 0–1，分母为 0 时返回 null（避免展示无意义的 0%） */
  proposalRate: number | null;
  /** 有应征 → 选定对接 */
  matchRate: number | null;
  /** 选定对接 → 完成 */
  completionRate: number | null;
}

export function computeFunnel(input: FunnelInput): FunnelMetrics {
  return {
    proposalRate: input.needsTotal === 0 ? null : input.needsWithProposals / input.needsTotal,
    matchRate:
      input.needsWithProposals === 0 ? null : input.needsMatched / input.needsWithProposals,
    completionRate: input.needsMatched === 0 ? null : input.needsCompleted / input.needsMatched,
  };
}

export function percent(value: number | null): string {
  if (value === null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}
