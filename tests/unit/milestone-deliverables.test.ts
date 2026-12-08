import { describe, it, expect } from "vitest";
import { normalizeDeliverables, parseStoredDeliverables } from "@/domain/milestone/deliverables";

describe("里程碑交付物（F25）", () => {
  it("空值返回空清单", () => {
    expect(normalizeDeliverables(null)).toEqual({ ok: true, value: [] });
    expect(normalizeDeliverables([])).toEqual({ ok: true, value: [] });
  });

  it("链接类交付物保留名称、地址与说明", () => {
    const res = normalizeDeliverables([
      { kind: "REPO", name: "源码", url: "https://github.com/a/b", note: "主分支" },
      { kind: "FILE", name: "原型", url: "/api/files/abc.pdf" },
    ]);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value).toHaveLength(2);
      expect(res.value[0]?.kind).toBe("REPO");
      expect(res.value[1]?.url).toBe("/api/files/abc.pdf");
    }
  });

  it("缺少名称或链接被拒绝", () => {
    expect(normalizeDeliverables([{ url: "https://a.com" }]).ok).toBe(false);
    const noUrl = normalizeDeliverables([{ kind: "LINK", name: "演示" }]);
    expect(noUrl.ok).toBe(false);
    if (!noUrl.ok) expect(noUrl.error).toContain("演示");
  });

  it("拒绝 javascript 等非法协议", () => {
    const res = normalizeDeliverables([{ kind: "LINK", name: "x", url: "javascript:alert(1)" }]);
    expect(res.ok).toBe(false);
  });

  it("文字说明必须有内容，最多 9 项", () => {
    expect(normalizeDeliverables([{ kind: "TEXT", name: "说明" }]).ok).toBe(false);
    expect(normalizeDeliverables([{ kind: "TEXT", name: "说明", note: "已完成" }]).ok).toBe(true);

    const tooMany = normalizeDeliverables(
      Array.from({ length: 10 }, (_, i) => ({ name: `文件${i}`, url: "https://a.com" })),
    );
    expect(tooMany.ok).toBe(false);
  });

  it("读取脏数据时降级为空清单，不影响页面", () => {
    expect(parseStoredDeliverables("not-json")).toEqual([]);
    expect(parseStoredDeliverables([{ bad: true }])).toEqual([]);
  });
});
