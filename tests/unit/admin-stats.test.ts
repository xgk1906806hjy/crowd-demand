import { describe, it, expect } from "vitest";
import { computeFunnel, percent } from "@/domain/admin/stats";

describe("运营看板漏斗（F27）", () => {
  it("正常口径计算三个转化率", () => {
    const m = computeFunnel({
      needsVoted100: 20,
      needsWithPledges: 5,
      needsFunded: 4,
      projectsCompleted: 2,
    });
    expect(m.conversionRate).toBeCloseTo(0.25);
    expect(m.fundingRate).toBeCloseTo(0.8);
    expect(m.deliveryRate).toBeCloseTo(0.5);
  });

  it("分母为 0 时返回 null，避免展示无意义的 0%", () => {
    const m = computeFunnel({
      needsVoted100: 0,
      needsWithPledges: 0,
      needsFunded: 0,
      projectsCompleted: 0,
    });
    expect(m.conversionRate).toBeNull();
    expect(m.fundingRate).toBeNull();
    expect(m.deliveryRate).toBeNull();
  });

  it("百分比格式化", () => {
    expect(percent(null)).toBe("—");
    expect(percent(0.2567)).toBe("25.7%");
    expect(percent(1)).toBe("100.0%");
  });
});
