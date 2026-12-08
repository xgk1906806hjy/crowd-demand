"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface BuilderProfileData {
  headline: string | null;
  bio: string | null;
  skills: string[];
  portfolioUrl: string | null;
  verifiedStatus: string;
  statusLabel: string;
  reviewNote: string | null;
  items: Array<{ title: string; description: string | null; url: string | null }>;
}

const STATUS_TONE: Record<string, string> = {
  VERIFIED: "bg-emerald-50 text-emerald-700",
  PENDING: "bg-amber-50 text-amber-700",
  REJECTED: "bg-rose-50 text-rose-700",
};

/** 开发者资料与作品集（F24）：保存后进入运营审核。 */
export function BuilderPanel({ initial }: { initial: BuilderProfileData | null }) {
  const router = useRouter();
  const [form, setForm] = useState({
    headline: initial?.headline ?? "",
    skills: (initial?.skills ?? []).join("、"),
    bio: initial?.bio ?? "",
    portfolioUrl: initial?.portfolioUrl ?? "",
  });
  const [items, setItems] = useState(
    initial?.items?.length
      ? initial.items.map((i) => ({
          title: i.title,
          url: i.url ?? "",
          description: i.description ?? "",
        }))
      : [{ title: "", url: "", description: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/builder/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          headline: form.headline,
          skills: form.skills,
          bio: form.bio,
          portfolioUrl: form.portfolioUrl,
          items: items.filter((i) => i.title.trim()),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "保存失败");
        return;
      }
      setMessage("已提交，等待运营审核；审核通过后方案卡片会显示「已认证开发者」。");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const field =
    "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900";

  return (
    <form onSubmit={submit} className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <div className="text-sm font-semibold text-slate-800">开发者资料</div>
          <p className="mt-1 text-xs text-slate-500">
            填写后提交运营审核。认证只核验资料真实性，不代表平台对交付能力的担保。
          </p>
        </div>
        <span
          className={`rounded-full px-2.5 py-1 text-xs ${
            STATUS_TONE[initial?.verifiedStatus ?? "PENDING"] ?? "bg-slate-100 text-slate-600"
          }`}
        >
          {initial?.statusLabel ?? "未填写"}
        </span>
      </div>

      {initial?.verifiedStatus === "REJECTED" && initial.reviewNote && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          审核意见：{initial.reviewNote}
        </p>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <label htmlFor="headline" className="text-sm font-medium text-slate-700">
          一句话介绍
        </label>
        <input
          id="headline"
          value={form.headline}
          onChange={(e) => setForm((p) => ({ ...p, headline: e.target.value }))}
          maxLength={60}
          placeholder="例：5 年前端，做过 3 个 SaaS 后台"
          className={field}
        />

        <label htmlFor="skills" className="mt-4 block text-sm font-medium text-slate-700">
          技能标签
        </label>
        <input
          id="skills"
          value={form.skills}
          onChange={(e) => setForm((p) => ({ ...p, skills: e.target.value }))}
          placeholder="用「、」或逗号分隔，最多 12 个，例如：React、Node.js、小程序"
          className={field}
        />

        <label htmlFor="bio" className="mt-4 block text-sm font-medium text-slate-700">
          个人介绍
        </label>
        <textarea
          id="bio"
          value={form.bio}
          onChange={(e) => setForm((p) => ({ ...p, bio: e.target.value }))}
          rows={4}
          maxLength={1000}
          placeholder="擅长的领域、交付过的项目类型、可投入的时间"
          className={field}
        />

        <label htmlFor="portfolioUrl" className="mt-4 block text-sm font-medium text-slate-700">
          主页 / 仓库链接（可选）
        </label>
        <input
          id="portfolioUrl"
          value={form.portfolioUrl}
          onChange={(e) => setForm((p) => ({ ...p, portfolioUrl: e.target.value }))}
          placeholder="https://github.com/yourname"
          className={field}
        />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between">
          <div className="text-sm font-medium text-slate-700">作品集（最多 6 条）</div>
          {items.length < 6 && (
            <button
              type="button"
              onClick={() => setItems((p) => [...p, { title: "", url: "", description: "" }])}
              className="text-sm text-slate-600 hover:underline"
            >
              + 添加
            </button>
          )}
        </div>
        <div className="mt-3 space-y-3">
          {items.map((item, index) => (
            <div key={index} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-center gap-2">
                <input
                  value={item.title}
                  onChange={(e) =>
                    setItems((p) => p.map((x, i) => (i === index ? { ...x, title: e.target.value } : x)))
                  }
                  placeholder="作品名称"
                  className="flex-1 rounded border border-slate-300 px-2 py-1 text-sm"
                />
                {items.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setItems((p) => p.filter((_, i) => i !== index))}
                    className="text-xs text-slate-400 hover:text-rose-600"
                  >
                    删除
                  </button>
                )}
              </div>
              <input
                value={item.url}
                onChange={(e) =>
                  setItems((p) => p.map((x, i) => (i === index ? { ...x, url: e.target.value } : x)))
                }
                placeholder="https://…（可选）"
                className="mt-2 w-full rounded border border-slate-300 px-2 py-1 text-sm"
              />
              <textarea
                value={item.description}
                onChange={(e) =>
                  setItems((p) =>
                    p.map((x, i) => (i === index ? { ...x, description: e.target.value } : x)),
                  )
                }
                rows={2}
                placeholder="做了什么、你负责哪部分（可选）"
                className="mt-2 w-full rounded border border-slate-300 px-2 py-1 text-sm"
              />
            </div>
          ))}
        </div>
      </div>

      {message && <p className="text-sm text-emerald-700">{message}</p>}

      <button
        type="submit"
        disabled={busy}
        className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
      >
        {busy ? "提交中…" : "保存并提交审核"}
      </button>
    </form>
  );
}
