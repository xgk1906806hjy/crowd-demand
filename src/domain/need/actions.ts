import { NeedStatus } from "@prisma/client";
import { NEED_TRANSITIONS } from "@/domain/need/state-machine";
import { NEED_MAX_IDLE_DAYS } from "@/domain/need/expiry";

/**
 * 发起者可执行的生命周期动作（F06 / F35）。
 *
 * 动作列表由状态机推导，禁止在 UI 层硬编码状态集合：
 * 服务端算好 `NeedActionView[]` 再传给客户端组件，组件只负责渲染与提交。
 */
export interface NeedActionView {
  to: NeedStatus;
  label: string;
  tone: "primary" | "neutral" | "danger";
  /** 需要二次确认时展示的提示语 */
  confirm: string | null;
  /** 按钮下方的补充说明 */
  hint: string | null;
}

interface ActionMeta {
  label: string;
  tone: NeedActionView["tone"];
  confirm?: string;
  hint?: string;
}

const ACTION_META: Readonly<Partial<Record<`${NeedStatus}->${NeedStatus}`, ActionMeta>>> = {
  "DRAFT->COLLECTING": {
    label: "发布需求",
    tone: "primary",
    hint: "发布后需求进入「征集中」，开始接受应征。",
  },
  "COLLECTING->IN_PROGRESS": {
    label: "标记为对接中",
    tone: "neutral",
    hint: "也可以在下方选定一份应征，状态会自动进入「对接中」。",
  },
  "COLLECTING->CLOSED": {
    label: "关闭需求",
    tone: "danger",
    confirm: "确认关闭该需求？关闭后不再接受应征，之后你可以随时重新打开。",
  },
  "IN_PROGRESS->COMPLETED": {
    label: "标记已完成",
    tone: "primary",
  },
  "IN_PROGRESS->CLOSED": {
    label: "关闭需求",
    tone: "danger",
    confirm: "确认关闭该需求？关闭后不再接受应征，之后你可以随时重新打开。",
  },
  "CLOSED->COLLECTING": {
    label: "重新打开",
    tone: "primary",
    confirm: `重新打开后需求回到「征集中」并重新接受应征，展示有效期重新计算为 ${NEED_MAX_IDLE_DAYS} 天。`,
  },
};

/** 按当前状态列出发起者可执行的动作（顺序即展示顺序）。 */
export function buildRequesterActions(status: NeedStatus): NeedActionView[] {
  return NEED_TRANSITIONS[status].map((to) => {
    const meta = ACTION_META[`${status}->${to}`];
    return {
      to,
      label: meta?.label ?? `流转到 ${to}`,
      tone: meta?.tone ?? "neutral",
      confirm: meta?.confirm ?? null,
      hint: meta?.hint ?? null,
    };
  });
}
