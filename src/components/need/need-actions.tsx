"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { NeedActionView } from "@/domain/need/actions";

interface Props {
  needId: string;
  /** 服务端按状态机算好的可执行动作，组件只负责渲染与提交 */
  actions: NeedActionView[];
}

const TONE_CLASS: Record<NeedActionView["tone"], string> = {
  primary: "rounded-lg bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-700",
  neutral: "rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:border-slate-500",
  danger:
    "rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:border-rose-400 hover:text-rose-600",
};

/** 发起者操作（F06 / F35）：发布、流转、关闭、重新打开。 */
export function NeedActions({ needId, actions }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function transition(action: NeedActionView) {
    if (action.confirm && !window.confirm(action.confirm)) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/needs/${needId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: action.to, reason: `发起者操作：${action.label}` }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "操作失败");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  if (actions.length === 0) return null;

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap justify-end gap-2">
        {actions.map((action) => (
          <button
            key={action.to}
            type="button"
            disabled={busy}
            onClick={() => void transition(action)}
            className={`${TONE_CLASS[action.tone]} disabled:opacity-50`}
          >
            {action.label}
          </button>
        ))}
      </div>
      {actions.map((action) =>
        action.hint ? (
          <span key={`${action.to}-hint`} className="text-xs text-slate-400">
            {action.hint}
          </span>
        ) : null,
      )}
      {message && <span className="text-xs text-rose-600">{message}</span>}
    </div>
  );
}
