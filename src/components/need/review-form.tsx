"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

/** 交付后评价（F26）：1-5 星 + 文字，需求方与开发者各可评价一次。 */
export function ReviewForm({ projectId }: { projectId: string }) {
  const router = useRouter();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/projects/${projectId}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, comment }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "评价失败");
        return;
      }
      setMessage("评价已提交，感谢反馈。");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 rounded-xl border border-slate-200 p-4">
      <div className="text-sm font-medium text-slate-700">评价本次交付</div>
      <p className="mt-1 text-xs text-slate-500">
        评价会作为公开信号展示；不构成任何收益承诺，也不影响已放款结果。
      </p>
      <div className="mt-2 flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => setRating(n)}
            aria-label={`${n} 星`}
            className={
              "rounded px-1 text-xl " + (n <= rating ? "text-amber-500" : "text-slate-300")
            }
          >
            ★
          </button>
        ))}
        <span className="ml-2 text-xs text-slate-500">{rating} / 5</span>
      </div>
      <textarea
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        rows={3}
        maxLength={500}
        placeholder="交付是否达到约定标准？沟通与进度如何？（可选）"
        className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-slate-900"
      />
      {message && <p className="mt-2 text-sm text-emerald-700">{message}</p>}
      <button
        type="submit"
        disabled={busy}
        className="mt-2 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
      >
        {busy ? "提交中…" : "提交评价"}
      </button>
    </form>
  );
}
