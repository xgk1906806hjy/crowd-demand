"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ClueCategoryCounts, ClueSourceView, ClueView } from "@/domain/clue/service";
import { displayDateTime } from "@/lib/display";

const STATUS_TEXT: Record<string, string> = {
  COLLECTED: "已采集",
  FEATURED: "已收录",
  DISCARDED: "已丢弃",
};

/** 分类展示名与配色（与热榜页保持一致）。 */
const CATEGORY_TEXT: Record<string, string> = {
  TECH: "技术类",
  DAILY: "大众类",
  OTHER: "其他",
};

const CATEGORY_BADGE: Record<string, string> = {
  TECH: "bg-sky-50 text-sky-700 ring-sky-200",
  DAILY: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  OTHER: "bg-slate-100 text-slate-600 ring-slate-200",
};

const CATEGORY_TABS: Array<{ key: string; label: string }> = [
  { key: "", label: "全部" },
  { key: "TECH", label: "技术类" },
  { key: "DAILY", label: "大众类" },
  { key: "OTHER", label: "其他" },
];

/** 线索审核面板（F29）：分类筛选、收录/丢弃、来源启停、手动采集。 */
export function ClueAdminPanel() {
  const router = useRouter();
  const [items, setItems] = useState<ClueView[]>([]);
  const [sources, setSources] = useState<ClueSourceView[]>([]);
  const [counts, setCounts] = useState<ClueCategoryCounts>({ TECH: 0, DAILY: 0, OTHER: 0 });
  const [category, setCategory] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/clues${category ? `?category=${category}` : ""}`);
    const data = await res.json();
    if (res.ok) {
      setItems(data.data.items as ClueView[]);
      setSources(data.data.sources as ClueSourceView[]);
      setCounts((data.data.counts as ClueCategoryCounts) ?? { TECH: 0, DAILY: 0, OTHER: 0 });
    } else {
      setMessage(data.error ?? "加载失败");
    }
    setLoaded(true);
  }, [category]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(fn: () => Promise<Response>, okText: string) {
    setMessage("");
    setBusy(true);
    try {
      const res = await fn();
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "操作失败");
        return;
      }
      setMessage(okText);
      await load();
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const review = (id: string, action: "FEATURE" | "DISCARD") =>
    act(
      () =>
        fetch(`/api/admin/clues/${id}/review`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        }),
      action === "FEATURE" ? "已收录" : "已丢弃",
    );

  const toggleSource = (key: string, enabled: boolean) =>
    act(
      () =>
        fetch("/api/admin/clues/sources", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ key, enabled }),
        }),
      enabled ? "来源已启用" : "来源已停用",
    );

  const collect = () =>
    act(
      () => fetch("/api/admin/clues/collect", { method: "POST" }),
      "采集完成",
    );

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">需求线索</h2>
          <p className="mt-1 text-sm text-slate-500">
            共 {items.length} 条。收录后热榜展示徽标；丢弃后热榜隐藏且不再合并新提及。
            分类由判定模型给出，技术类与大众类分开看，避免一类挤掉另一类。
          </p>
        </div>
        <button
          type="button"
          onClick={() => void collect()}
          disabled={busy}
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? "处理中…" : "立即采集"}
        </button>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {CATEGORY_TABS.map((t) => {
          const count =
            t.key === ""
              ? counts.TECH + counts.DAILY + counts.OTHER
              : counts[t.key as keyof ClueCategoryCounts] ?? 0;
          const isActive = t.key === category;
          return (
            <button
              key={t.key || "all"}
              type="button"
              disabled={busy}
              onClick={() => setCategory(t.key)}
              className={
                "rounded-full px-3 py-1 text-sm ring-1 transition disabled:opacity-50 " +
                (isActive
                  ? "bg-slate-900 text-white ring-slate-900"
                  : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-400")
              }
            >
              {t.label}
              <span className={isActive ? "ml-1.5 text-slate-300" : "ml-1.5 text-slate-400"}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {sources.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate-500">采集来源：</span>
          {sources.map((s) => (
            <button
              key={s.key}
              type="button"
              disabled={busy}
              onClick={() => void toggleSource(s.key, !s.enabled)}
              className={
                "rounded-full px-3 py-1 text-xs ring-1 disabled:opacity-50 " +
                (s.enabled
                  ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
                  : "bg-slate-100 text-slate-400 ring-slate-200")
              }
            >
              {s.name} · {s.enabled ? "启用中" : "已停用"}
            </button>
          ))}
        </div>
      )}

      {message && <p className="mt-3 text-sm text-amber-600">{message}</p>}

      {loaded && items.length === 0 && (
        <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          还没有线索。点「立即采集」跑一次，或等定时任务自动执行。
        </div>
      )}

      <div className="mt-4 space-y-3">
        {items.map((item) => (
          <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.title}</span>
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs ring-1 " +
                      (CATEGORY_BADGE[item.category] ?? CATEGORY_BADGE.OTHER)
                    }
                  >
                    {CATEGORY_TEXT[item.category] ?? item.category}
                  </span>
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs " +
                      (item.status === "FEATURED"
                        ? "bg-emerald-50 text-emerald-700"
                        : item.status === "DISCARDED"
                          ? "bg-slate-100 text-slate-400"
                          : "bg-slate-100 text-slate-600")
                    }
                  >
                    {STATUS_TEXT[item.status] ?? item.status}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-600">{item.summary}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">{item.mentionerCount} 人提及</span>
                  <span>共 {item.mentionCount} 次</span>
                  <span>最近 {displayDateTime(item.lastSeenAt)}</span>
                  {item.sources.map((s) => (
                    <a
                      key={s.sourceKey}
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="underline hover:text-slate-900"
                    >
                      {s.name} ↗
                    </a>
                  ))}
                </div>
              </div>
              {item.status !== "DISCARDED" && (
                <div className="flex shrink-0 gap-2">
                  {item.status !== "FEATURED" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void review(item.id, "FEATURE")}
                      className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs text-white hover:bg-slate-700 disabled:opacity-50"
                    >
                      收录
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void review(item.id, "DISCARD")}
                    className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                  >
                    丢弃
                  </button>
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
