import { describe, it, expect } from "vitest";
import { NEED_TEMPLATES, applyTemplate, findTemplate } from "@/domain/need/templates";

describe("需求模板（F21 / F34）", () => {
  it("提供 4 个模板，id 唯一", () => {
    expect(NEED_TEMPLATES).toHaveLength(4);
    const ids = new Set(NEED_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(4);
  });

  it("模板不再携带任何需求模式", () => {
    for (const t of NEED_TEMPLATES) {
      expect("mode" in t).toBe(false);
    }
  });

  it("applyTemplate 只返回内容预填，不含模式", () => {
    const prefill = applyTemplate("tool");
    expect(prefill).not.toBeNull();
    if (!prefill) return;
    expect("mode" in prefill).toBe(false);
    expect(prefill.description.length).toBeGreaterThan(100);
    expect(prefill.checklist.length).toBeGreaterThan(0);
  });

  it("未知模板返回 null", () => {
    expect(applyTemplate("nope")).toBeNull();
    expect(findTemplate("nope")).toBeNull();
    expect(findTemplate(null)).toBeNull();
  });

  it("findTemplate 能按 id 命中", () => {
    expect(findTemplate("report")?.name).toContain("报表");
  });
});
