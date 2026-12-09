import { describe, it, expect } from "vitest";
import { NeedStatus } from "@prisma/client";
import {
  NEED_TRANSITIONS,
  NEED_STATUS_LABEL,
  ACTIVE_STATUSES,
  NEED_FILTERS,
  AUTO_CLOSABLE_STATUSES,
  canTransition,
  isTerminal,
  isPubliclyVisible,
  isOpenForProposals,
  isAutoClosable,
  isReopenable,
} from "@/domain/need/state-machine";

describe("需求状态机（F06 / F34 / F35）", () => {
  it("主流程：草稿 → 征集中 → 对接中 → 已完成", () => {
    expect(canTransition(NeedStatus.DRAFT, NeedStatus.COLLECTING)).toBe(true);
    expect(canTransition(NeedStatus.COLLECTING, NeedStatus.IN_PROGRESS)).toBe(true);
    expect(canTransition(NeedStatus.IN_PROGRESS, NeedStatus.COMPLETED)).toBe(true);
  });

  it("征集中与对接中都可以直接关闭", () => {
    expect(canTransition(NeedStatus.COLLECTING, NeedStatus.CLOSED)).toBe(true);
    expect(canTransition(NeedStatus.IN_PROGRESS, NeedStatus.CLOSED)).toBe(true);
  });

  it("已关闭可由发起者重新打开回到征集中（F35）", () => {
    expect(canTransition(NeedStatus.CLOSED, NeedStatus.COLLECTING)).toBe(true);
    expect(isReopenable(NeedStatus.CLOSED)).toBe(true);
    expect(isReopenable(NeedStatus.COMPLETED)).toBe(false);
    // 重新打开只能回到征集中，不能跳级
    expect(canTransition(NeedStatus.CLOSED, NeedStatus.IN_PROGRESS)).toBe(false);
    expect(canTransition(NeedStatus.CLOSED, NeedStatus.COMPLETED)).toBe(false);
  });

  it("不允许跳过阶段", () => {
    expect(canTransition(NeedStatus.DRAFT, NeedStatus.IN_PROGRESS)).toBe(false);
    expect(canTransition(NeedStatus.COLLECTING, NeedStatus.COMPLETED)).toBe(false);
  });

  it("已完成是终态，已关闭不再是终态", () => {
    expect(isTerminal(NeedStatus.COMPLETED)).toBe(true);
    expect(isTerminal(NeedStatus.CLOSED)).toBe(false);
    expect(NEED_TRANSITIONS[NeedStatus.COMPLETED]).toHaveLength(0);
    expect(NEED_TRANSITIONS[NeedStatus.CLOSED]).toEqual([NeedStatus.COLLECTING]);
  });

  it("只有征集中与对接中参与 30 天自动关闭", () => {
    expect(AUTO_CLOSABLE_STATUSES).toEqual([NeedStatus.COLLECTING, NeedStatus.IN_PROGRESS]);
    expect(isAutoClosable(NeedStatus.COLLECTING)).toBe(true);
    expect(isAutoClosable(NeedStatus.IN_PROGRESS)).toBe(true);
    expect(isAutoClosable(NeedStatus.DRAFT)).toBe(false);
    expect(isAutoClosable(NeedStatus.COMPLETED)).toBe(false);
    expect(isAutoClosable(NeedStatus.CLOSED)).toBe(false);
  });

  it("历史状态只读，不再产生任何流转", () => {
    for (const s of [
      NeedStatus.PLEDGING,
      NeedStatus.BIDDING,
      NeedStatus.ACCEPTING,
      NeedStatus.FAILED,
      NeedStatus.REFUNDED,
    ]) {
      expect(NEED_TRANSITIONS[s]).toHaveLength(0);
      expect(isTerminal(s)).toBe(true);
    }
  });

  it("历史状态标签统一映射为当前语义，页面不出现旧词", () => {
    expect(NEED_STATUS_LABEL[NeedStatus.PLEDGING]).toBe("征集中");
    expect(NEED_STATUS_LABEL[NeedStatus.BIDDING]).toBe("征集中");
    expect(NEED_STATUS_LABEL[NeedStatus.ACCEPTING]).toBe("对接中");
    expect(NEED_STATUS_LABEL[NeedStatus.FAILED]).toBe("已关闭");
    expect(NEED_STATUS_LABEL[NeedStatus.REFUNDED]).toBe("已关闭");
    expect(NEED_STATUS_LABEL[NeedStatus.IN_PROGRESS]).toBe("对接中");
  });

  it("仅征集中可提交应征", () => {
    expect(isOpenForProposals(NeedStatus.COLLECTING)).toBe(true);
    expect(isOpenForProposals(NeedStatus.IN_PROGRESS)).toBe(false);
    expect(isOpenForProposals(NeedStatus.CLOSED)).toBe(false);
  });

  it("草稿对外不可见", () => {
    expect(isPubliclyVisible(NeedStatus.DRAFT)).toBe(false);
    expect(isPubliclyVisible(NeedStatus.COLLECTING)).toBe(true);
  });

  it("进行中集合覆盖历史活跃状态", () => {
    expect(ACTIVE_STATUSES).toContain(NeedStatus.COLLECTING);
    expect(ACTIVE_STATUSES).toContain(NeedStatus.IN_PROGRESS);
    expect(ACTIVE_STATUSES).toContain(NeedStatus.BIDDING);
  });

  it("筛选项不再出现众筹/悬赏等旧分类", () => {
    const labels = NEED_FILTERS.map((f) => f.label).join(",");
    expect(labels).not.toMatch(/众筹|悬赏|无偿|承诺/);
    expect(labels).toContain("征集中");
    expect(labels).toContain("对接中");
  });
});
