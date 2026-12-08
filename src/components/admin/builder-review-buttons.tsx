"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** 开发者资料审核（F24）：认证 / 驳回并填写意见。 */
export function BuilderReviewButtons({ profileId }: { profileId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function review(decision: "VERIFIED" | "REJECTED") {
    let note: string | undefined;
    if (decision === "REJECTED") {
      const input = window.prompt("驳回原因（会展示给开发者）");
      if (input === null) return;
      note = input.trim() || "资料不完整";
    }
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/admin/builders/${profileId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note }),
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
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void review("VERIFIED")}
          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          认证
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void review("REJECTED")}
          className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs text-rose-600 hover:bg-rose-50 disabled:opacity-50"
        >
          驳回
        </button>
      </div>
      {message && <span className="text-xs text-rose-600">{message}</span>}
    </div>
  );
}
