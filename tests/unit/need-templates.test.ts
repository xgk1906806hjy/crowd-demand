import { describe, it, expect } from "vitest";
import { NEED_TEMPLATES, applyTemplate, findTemplate } from "@/domain/need/templates";

describe("需求模板（F21）", () => {
  it("模板 id 唯一且预填内容满足发布最低要求", () => {
    const ids = new Set(NEED_TEMPLATES.map((t) => t.id));
    expect(ids.size).toBe(NEED_TEMPLATES.length);

    for (const tpl of NEED_TEMPLATES) {
      expect(tpl.name.length).toBeGreaterThan(1);
      expect(Array.from(tpl.description.trim()).length).toBeGreaterThanOrEqual(30);
      expect(tpl.checklist.length).toBeGreaterThan(0);
      expect(["CROWDFUND", "BOUNTY", "OPEN"]).toContain(tpl.mode);
    }
  });

  it("applyTemplate 返回预填字段与自查清单", () => {
    const prefill = applyTemplate("tool");
    expect(prefill).not.toBeNull();
    expect(prefill?.mode).toBe("BOUNTY");
    expect(prefill?.description).toContain("验收标准");
    expect(prefill?.expectedForm).toBeTruthy();
    expect(prefill?.checklist.length).toBeGreaterThan(0);
  });

  it("未知模板返回 null，不污染表单", () => {
    expect(applyTemplate("nope")).toBeNull();
    expect(applyTemplate(null)).toBeNull();
    expect(findTemplate(undefined)).toBeNull();
  });
});
