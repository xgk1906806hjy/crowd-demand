/**
 * 运营数据看板（F27）—— 纯计算 + 只读聚合。
 *
 * 北极星指标：付费承诺转化率 = 产生有效承诺的需求数 / 获得 100+ 票的需求数。
 * 该口径只用于衡量"热度能否转化为付费意愿"，不作为对外宣传的收益承诺。
 */

export interface FunnelInput {
  /** 获得 100+ 票的需求数 */
  needsVoted100: number;
  /** 产生过有效付费承诺的需求数 */
  needsWithPledges: number;
  /** 承诺达标进入竞标的需求数 */
  needsFunded: number;
  /** 完成交付的项目数 */
  projectsCompleted: number;
}

export interface FunnelMetrics {
  /** 0–1，分母为 0 时返回 null（避免展示无意义的 0%） */
  conversionRate: number | null;
  /** 承诺达标 / 有承诺 */
  fundingRate: number | null;
  /** 完成 / 达标 */
  deliveryRate: number | null;
}

export function computeFunnel(input: FunnelInput): FunnelMetrics {
  return {
    conversionRate:
      input.needsVoted100 === 0 ? null : input.needsWithPledges / input.needsVoted100,
    fundingRate:
      input.needsWithPledges === 0 ? null : input.needsFunded / input.needsWithPledges,
    deliveryRate:
      input.needsFunded === 0 ? null : input.projectsCompleted / input.needsFunded,
  };
}

export function percent(value: number | null): string {
  if (value === null) return "—";
  return `${(value * 100).toFixed(1)}%`;
}
