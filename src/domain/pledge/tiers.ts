/**
 * 承诺档位（F23）。
 *
 * 档位只影响「展示与默认金额」，不改变资金性质：都是可退的预购订金 / 定制款。
 * 文案红线：不得出现投资、收益、回报、股权、保本、返利等表述。
 */
export interface PledgeTier {
  id: string;
  /** 金额（分） */
  amount: bigint;
  label: string;
  /** 档位对应的交付权益，仅描述商品/服务本身 */
  perk: string;
}

export const PLEDGE_TIERS: readonly PledgeTier[] = [
  { id: "tier-10", amount: 1_000n, label: "¥10", perk: "成品上线后优先试用" },
  { id: "tier-49", amount: 4_900n, label: "¥49", perk: "定制款 9 折 + 优先试用" },
  { id: "tier-99", amount: 9_900n, label: "¥99", perk: "定制款 8 折 + 需求方答疑优先" },
  { id: "tier-199", amount: 19_900n, label: "¥199", perk: "定制款 8 折 + 一对一使用指导" },
] as const;

export function findTierById(id: string | null | undefined): PledgeTier | null {
  if (!id) return null;
  return PLEDGE_TIERS.find((t) => t.id === id) ?? null;
}

/** 金额恰好等于某个档位时返回该档位（自定义金额返回 null）。 */
export function matchTierByAmount(amount: bigint): PledgeTier | null {
  return PLEDGE_TIERS.find((t) => t.amount === amount) ?? null;
}

/**
 * 档位与金额一致性校验：传了档位就必须与金额匹配，避免"选 ¥99 档位却付 ¥10"。
 * 返回错误信息，合法返回 null。
 */
export function validateTierAmount(tierId: string | null | undefined, amount: bigint): string | null {
  if (!tierId) return null;
  const tier = findTierById(tierId);
  if (!tier) return "承诺档位不存在";
  if (tier.amount !== amount) return `档位金额与承诺金额不一致（${tier.label}）`;
  return null;
}
