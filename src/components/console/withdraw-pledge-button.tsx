"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** 退出承诺（F23）：仅承诺中、未达标锁定的订金可全额退回。 */
export function WithdrawPledgeButton({
  pledgeId,
  amountLabel,
}: {
  pledgeId: string;
  amountLabel: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function withdraw() {
    if (!window.confirm(`确认退回 ${amountLabel} 预购订金？退回后该需求进度会相应减少。`)) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/pledges/${pledgeId}/withdraw`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "撤回失败");
        return;
      }
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={() => void withdraw()}
        className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:border-rose-400 hover:text-rose-600 disabled:opacity-50"
      >
        {busy ? "退回中…" : "退出承诺"}
      </button>
      {message && <span className="max-w-[12rem] text-right text-xs text-rose-600">{message}</span>}
    </div>
  );
}
