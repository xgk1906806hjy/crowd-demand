import { describe, it, expect } from "vitest";
import {
  normalizeProfileInput,
  normalizeSkills,
  normalizeUrl,
} from "@/domain/builder/profile";

describe("开发者资料校验（F24）", () => {
  it("只接受 http/https 链接，拒绝 javascript 协议", () => {
    expect(normalizeUrl("")).toBeNull();
    expect(normalizeUrl("https://github.com/foo")).toBe("https://github.com/foo");
    expect(normalizeUrl("javascript:alert(1)")).toBe(false);
    expect(normalizeUrl("not-a-url")).toBe(false);
  });

  it("技能标签去重、去空、限制数量", () => {
    expect(normalizeSkills("React、react, Node.js ，")).toEqual(["React", "Node.js"]);
    const many = Array.from({ length: 20 }, (_, i) => `skill-${i}`);
    expect(normalizeSkills(many)).toHaveLength(12);
  });

  it("正常资料归一化通过", () => {
    const res = normalizeProfileInput({
      headline: "5 年前端",
      bio: "做过 SaaS 后台",
      skills: "React、Node.js",
      portfolioUrl: "https://example.com",
      items: [{ title: "项目 A", url: "https://example.com/a", description: "负责前端" }],
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.skills).toEqual(["React", "Node.js"]);
      expect(res.value.items).toHaveLength(1);
      expect(res.value.items[0]?.title).toBe("项目 A");
    }
  });

  it("超长介绍与超量作品被拒绝", () => {
    const longHeadline = normalizeProfileInput({ headline: "字".repeat(61) });
    expect(longHeadline.ok).toBe(false);

    const tooMany = normalizeProfileInput({
      items: Array.from({ length: 7 }, (_, i) => ({ title: `作品${i}` })),
    });
    expect(tooMany.ok).toBe(false);
  });

  it("作品链接非法时整体拒绝并指明作品", () => {
    const res = normalizeProfileInput({
      items: [{ title: "作品 A", url: "javascript:alert(1)" }],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error).toContain("作品 A");
  });
});
