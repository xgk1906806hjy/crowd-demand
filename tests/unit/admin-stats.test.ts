import { describe, it, expect } from "vitest";
import { computeFunnel, percent } from "@/domain/admin/stats";

describe("运营漏斗（F27 / F34）", () => {
  it("按 发布 → 应征 → 对接 → 完成 计算三段转化", () => {
    const m = computeFunnel({
      needsTotal: 100,
      needsWithProposals: 40,
      needsMatched: 20,
      needsCompleted: 10,
    });
    expect(m.proposalRate).toBeCloseTo(0.4);
    expect(m.matchRate).toBeCloseTo(0.5);
    expect(m.completionRate).toBeCloseTo(0.5);
  });

  it("分母为 0 时返回 null，避免展示无意义的 0%", () => {
    const m = computeFunnel({
      needsTotal: 0,
      needsWithProposals: 0,
      needsMatched: 0,
      needsCompleted: 0,
    });
    expect(m.proposalRate).toBeNull();
    expect(m.matchRate).toBeNull();
    expect(m.completionRate).toBeNull();
  });

  it("percent 格式化保留一位小数", () => {
    expect(percent(null)).toBe("—");
    expect(percent(0.4567)).toBe("45.7%");
    expect(percent(1)).toBe("100.0%");
  });
});
