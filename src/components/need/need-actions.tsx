"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  needId: string;
  status: "DRAFT" | "COLLECTING" | "IN_PROGRESS";
}

/** 发起者操作（F06）：草稿发布、关闭需求、标记完成。 */
export function NeedActions({ needId, status }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function transition(to: "COLLECTING" | "COMPLETED" | "CLOSED", reason: string) {
    if (to === "CLOSED" && !window.confirm("确认关闭该需求？关闭后不再接受应征，且不可恢复。")) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/needs/${needId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, reason }),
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

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap gap-2">
        {status === "DRAFT" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void transition("COLLECTING", "发起者发布草稿")}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
          >
            发布需求
          </button>
        )}
        {status === "COLLECTING" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void transition("CLOSED", "发起者关闭需求")}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:border-rose-400 hover:text-rose-600 disabled:opacity-50"
          >
            关闭需求
          </button>
        )}
        {status === "IN_PROGRESS" && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void transition("COMPLETED", "发起者标记已完成")}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              标记已完成
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void transition("CLOSED", "发起者中止需求")}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-600 hover:border-rose-400 hover:text-rose-600 disabled:opacity-50"
            >
              关闭需求
            </button>
          </>
        )}
      </div>
      {message && <span className="text-xs text-rose-600">{message}</span>}
    </div>
  );
}
