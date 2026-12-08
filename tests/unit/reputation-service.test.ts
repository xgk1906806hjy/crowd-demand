import { describe, it, expect, beforeEach } from "vitest";
import { ReputationService } from "@/domain/reputation/service";

/** v0.9 信誉分：以「应征被选定」为正向信号，不再依赖项目与放款。 */
function makeDb(rows: Array<{ builderId: string; status: string }>) {
  return {
    proposal: {
      count: async ({ where }: { where: { builderId: string; status?: string } }) =>
        rows.filter(
          (r) =>
            r.builderId === where.builderId &&
            (where.status === undefined || r.status === where.status),
        ).length,
    },
    user: {
      update: async () => ({}),
    },
  };
}

describe("ReputationService（F03 / F34）", () => {
  let rows: Array<{ builderId: string; status: string }>;

  beforeEach(() => {
    rows = [];
  });

  it("没有应征时为基础分 60", async () => {
    const svc = new ReputationService(makeDb(rows) as never);
    const view = await svc.compute("u1");
    expect(view.score).toBe(60);
    expect(view.totalProjects).toBe(0);
    expect(view.completedProjects).toBe(0);
  });

  it("每被选定一次加 8 分", async () => {
    rows.push({ builderId: "u1", status: "SELECTED" });
    const svc = new ReputationService(makeDb(rows) as never);
    const view = await svc.compute("u1");
    expect(view.score).toBe(68);
    expect(view.completedProjects).toBe(1);
    expect(view.totalProjects).toBe(1);
  });

  it("未被选定的应征计入总数但不加分", async () => {
    rows.push({ builderId: "u1", status: "SUBMITTED" }, { builderId: "u1", status: "REJECTED" });
    const svc = new ReputationService(makeDb(rows) as never);
    const view = await svc.compute("u1");
    expect(view.score).toBe(60);
    expect(view.totalProjects).toBe(2);
    expect(view.completedProjects).toBe(0);
  });

  it("上限 100 分", async () => {
    for (let i = 0; i < 20; i += 1) rows.push({ builderId: "u1", status: "SELECTED" });
    const svc = new ReputationService(makeDb(rows) as never);
    const view = await svc.compute("u1");
    expect(view.score).toBe(100);
  });

  it("只统计本人的应征", async () => {
    rows.push({ builderId: "u1", status: "SELECTED" }, { builderId: "u2", status: "SELECTED" });
    const svc = new ReputationService(makeDb(rows) as never);
    expect((await svc.compute("u1")).completedProjects).toBe(1);
    expect((await svc.compute("u2")).completedProjects).toBe(1);
  });

  it("退款相关字段恒为 0（平台不再经手资金）", async () => {
    const svc = new ReputationService(makeDb(rows) as never);
    const view = await svc.compute("u1");
    expect(view.refundedProjects).toBe(0);
    expect(view.refundRate).toBe(0);
  });
});
