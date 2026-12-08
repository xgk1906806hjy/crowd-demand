import type { NeedMode } from "@prisma/client";

/**
 * 需求模板与发布引导（F21）。
 *
 * 目的：多数用户能说清「哪里烦」，但写不出开发者可报价的规格。模板用固定结构
 * （现状 / 频率 / 期望 / 验收）把痛点补齐，减少来回追问，提高提案质量。
 *
 * 纯数据 + 纯函数，前端只做预填，最终校验仍以 NeedService 为准。
 */
export interface NeedTemplate {
  id: string;
  name: string;
  /** 一句话说明适合什么需求 */
  hint: string;
  /** 推荐模式，仅作默认选中，用户可改 */
  mode: NeedMode;
  titleExample: string;
  expectedForm: string;
  audience: string;
  /** 描述骨架：{} 占位提示，用户直接替换 */
  description: string;
  /** 发布前自查清单 */
  checklist: readonly string[];
}

const CROWDFUND: NeedMode = "CROWDFUND";
const BOUNTY: NeedMode = "BOUNTY";
const OPEN: NeedMode = "OPEN";

export const NEED_TEMPLATES: readonly NeedTemplate[] = [
  {
    id: "tool",
    name: "小工具 / 脚本",
    hint: "重复手工操作，想一键完成",
    mode: BOUNTY,
    titleExample: "能把微信群里的会议通知自动整理成日程的小工具",
    expectedForm: "网页工具 / 浏览器插件",
    audience: "经常开线上会的小团队",
    description: [
      "【现在怎么做】目前每天手动从聊天记录里翻通知，复制时间地点到日历，平均每天花 20 分钟。",
      "【痛点】消息分散在多个群，容易漏；格式不统一，复制经常出错。",
      "【期望效果】粘贴一段通知就能识别时间、地点、参与人，一键加入日历，支持批量。",
      "【使用频率】每天 3-5 次，团队 5-10 人共用。",
      "【验收标准】给出 10 条真实通知，至少 9 条能正确解析；提供使用说明。",
    ].join("\n\n"),
    checklist: ["写清现在的手工步骤与耗时", "给出真实样例", "说明验收标准"],
  },
  {
    id: "app-feature",
    name: "App / 小程序功能",
    hint: "现有产品缺一个具体功能",
    mode: CROWDFUND,
    titleExample: "给记账 App 加一个「按项目分摊」的功能",
    expectedForm: "微信小程序 / App 内新页面",
    audience: "需要按项目报销的自由职业者",
    description: [
      "【使用场景】接多个项目时，每笔支出要归到具体项目，月底按项目导出报表。",
      "【现有做法】用标签手动标记，导出后再用 Excel 二次整理，容易漏标。",
      "【期望效果】记账时可选项目，支持一个项目多人分摊，月底一键导出项目报表。",
      "【边界情况】跨月项目、退款、部分报销。",
      "【验收标准】用 20 笔模拟数据跑通：标记 → 分摊 → 导出，金额合计与手工核对一致。",
    ].join("\n\n"),
    checklist: ["说明现有替代方案为什么不够用", "列出边界情况", "给出可核对的验收数据"],
  },
  {
    id: "report",
    name: "数据报表 / 看板",
    hint: "多个数据源想合成一张表",
    mode: BOUNTY,
    titleExample: "把三个平台的订单数据合成一张日报看板",
    expectedForm: "网页看板 + 每日自动刷新",
    audience: "同时运营多个渠道的小商家",
    description: [
      "【数据来源】平台 A / 平台 B / 手工录入的线下单，字段不完全一致。",
      "【现在怎么做】每天早上人工导出三份表，复制到 Excel 合并，约 1 小时。",
      "【期望效果】每天自动拉取并合并，展示订单数、金额、退款率，可按渠道筛选。",
      "【口径要求】金额按支付时间统计，退款按发生时间冲减；时区统一为北京时间。",
      "【验收标准】用过去 7 天数据对比人工结果，各项误差为 0；刷新失败有告警。",
    ].join("\n\n"),
    checklist: ["写清数据来源与字段差异", "明确统计口径与时区", "说明失败时的兜底"],
  },
  {
    id: "automation",
    name: "流程自动化",
    hint: "多系统之间反复搬运数据",
    mode: OPEN,
    titleExample: "客户填表后自动建档并通知负责人",
    expectedForm: "自动化脚本 / Webhook 集成",
    audience: "没有开发资源的 3-5 人小团队",
    description: [
      "【现有流程】客户在表单提交后，人工复制到表格，再在群里 @ 负责人，平均延迟 2 小时。",
      "【痛点】漏单、重复建档、负责人不清楚优先级。",
      "【期望效果】表单提交后自动去重建档，按规则分配负责人并推送通知。",
      "【约束】不引入付费 SaaS，尽量用现有工具的组合能力。",
      "【验收标准】连续 20 条测试提交：无漏单、无重复、通知在 1 分钟内送达。",
    ].join("\n\n"),
    checklist: ["画清现有流程的每一步", "说明不能改动的约束", "给出可量化的验收指标"],
  },
] as const;

export function findTemplate(id: string | null | undefined): NeedTemplate | null {
  if (!id) return null;
  return NEED_TEMPLATES.find((t) => t.id === id) ?? null;
}

export interface TemplatePrefill {
  mode: NeedMode;
  titleExample: string;
  description: string;
  expectedForm: string;
  targetAudience: string;
  checklist: readonly string[];
}

/** 取模板预填内容；未知 id 返回 null（前端保持原表单）。 */
export function applyTemplate(id: string | null | undefined): TemplatePrefill | null {
  const tpl = findTemplate(id);
  if (!tpl) return null;
  return {
    mode: tpl.mode,
    titleExample: tpl.titleExample,
    description: tpl.description,
    expectedForm: tpl.expectedForm,
    targetAudience: tpl.audience,
    checklist: tpl.checklist,
  };
}
