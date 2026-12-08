import { describe, it, expect } from "vitest";
import {
  NEED_SORTS,
  SORT_LABEL,
  normalizeSort,
  buildNeedOrderBy,
} from "@/domain/need/query";

describe("需求榜单排序（F08 / F34）", () => {
  it("只保留三种口径", () => {
    expect([...NEED_SORTS]).toEqual(["hot", "latest", "deadline"]);
    expect(SORT_LABEL.hot).toBe("应征最多");
    expect(SORT_LABEL.latest).toBe("最新发布");
    expect(SORT_LABEL.deadline).toBe("即将截止");
  });

  it("未知或旧口径回退到 hot", () => {
    expect(normalizeSort(null)).toBe("hot");
    expect(normalizeSort("pledge")).toBe("hot");
    expect(normalizeSort("bogus")).toBe("hot");
  });

  it("hot 按应征数量倒序", () => {
    expect(buildNeedOrderBy("hot")[0]).toEqual({ proposals: { _count: "desc" } });
  });

  it("latest 按发布时间倒序", () => {
    expect(buildNeedOrderBy("latest")[0]).toEqual({ publishedAt: "desc" });
  });

  it("deadline 按截止时间正序", () => {
    expect(buildNeedOrderBy("deadline")[0]).toEqual({ deadline: "asc" });
  });

  it("所有排序都以 id 兜底，保证分页稳定", () => {
    for (const s of NEED_SORTS) {
      const order = buildNeedOrderBy(s);
      expect(order[order.length - 1]).toEqual({ id: "asc" });
    }
  });
});
