"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Mode = "submit" | "accept";
type Panel = "none" | "submit" | "reject";

/** 里程碑操作（F14/F15）：提交交付物 / 验收通过放款 / 驳回。 */
export function MilestoneActions({ milestoneId, mode }: { milestoneId: string; mode: Mode }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<Panel>("none");
  const [text, setText] = useState("");
  const [links, setLinks] = useState<Array<{ name: string; url: string }>>([{ name: "", url: "" }]);
  const [message, setMessage] = useState("");

  async function post(kind: "submit" | "accept" | "reject") {
    if (
      kind === "accept" &&
      !window.confirm("确认验收通过？通过后将立即从托管账户向开发者放款，不可撤销。")
    ) {
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const deliverables =
        kind === "submit"
          ? links
              .filter((l) => l.name.trim() && l.url.trim())
              .map((l) => ({ kind: "LINK", name: l.name.trim(), url: l.url.trim() }))
          : undefined;
      const res = await fetch(`/api/milestones/${milestoneId}/${kind}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          kind === "submit"
            ? { note: text, deliverables }
            : kind === "reject"
              ? { reason: text }
              : {},
        ),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "操作失败");
        return;
      }
      setPanel("none");
      setText("");
      setLinks([{ name: "", url: "" }]);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        {mode === "submit" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setPanel(panel === "submit" ? "none" : "submit")}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-700 hover:border-slate-900 disabled:opacity-50"
          >
            提交交付物
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void post("accept")}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              验收通过并放款
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setPanel(panel === "reject" ? "none" : "reject")}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600 hover:border-rose-400 hover:text-rose-600 disabled:opacity-50"
            >
              驳回
            </button>
          </>
        )}
      </div>

      {panel !== "none" && (
        <div className="mt-1 w-72 rounded-lg border border-slate-200 bg-white p-2 shadow-sm">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder={
              panel === "submit" ? "交付说明（可选）：功能范围、使用方式" : "驳回原因（至少 5 字）"
            }
            className="w-full rounded border border-slate-300 px-2 py-1 text-xs outline-none"
          />

          {panel === "submit" && (
            <div className="mt-2 space-y-1">
              <div className="text-[11px] text-slate-500">交付链接（演示地址 / 仓库 / 文件）</div>
              {links.map((link, index) => (
                <div key={index} className="flex gap-1">
                  <input
                    value={link.name}
                    onChange={(e) =>
                      setLinks((p) => p.map((x, i) => (i === index ? { ...x, name: e.target.value } : x)))
                    }
                    placeholder="名称"
                    className="w-20 rounded border border-slate-300 px-1.5 py-1 text-xs"
                  />
                  <input
                    value={link.url}
                    onChange={(e) =>
                      setLinks((p) => p.map((x, i) => (i === index ? { ...x, url: e.target.value } : x)))
                    }
                    placeholder="https://…"
                    className="min-w-0 flex-1 rounded border border-slate-300 px-1.5 py-1 text-xs"
                  />
                  {links.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLinks((p) => p.filter((_, i) => i !== index))}
                      className="text-xs text-slate-400"
                      aria-label="删除链接"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
              {links.length < 3 && (
                <button
                  type="button"
                  onClick={() => setLinks((p) => [...p, { name: "", url: "" }])}
                  className="text-[11px] text-slate-500 hover:underline"
                >
                  + 再加一个链接
                </button>
              )}
            </div>
          )}

          <div className="mt-1 flex justify-end gap-2">
            <button type="button" onClick={() => setPanel("none")} className="text-xs text-slate-400">
              取消
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void post(panel)}
              className="rounded bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50"
            >
              确认
            </button>
          </div>
        </div>
      )}

      {message && <span className="text-xs text-rose-600">{message}</span>}
    </div>
  );
}
