"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { NEED_TEMPLATES, applyTemplate } from "@/domain/need/templates";
import { COMMITMENT_ITEMS, COMMITMENT_TITLE } from "@/domain/need/commitment";

const DESC_MIN = 30;

/** 发布需求表单（F04 / F34）。所有校验以服务端为准，前端只做即时提示。 */
export function NewNeedForm() {
  const router = useRouter();
  const [form, setForm] = useState({
    title: "",
    description: "",
    targetAudience: "",
    expectedForm: "",
    budgetNote: "",
    deadline: "",
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState<{ url: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<readonly string[]>([]);
  const [commitmentAccepted, setCommitmentAccepted] = useState(false);

  function update(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  /** F21：套用模板只做预填，用户仍可逐字段修改。 */
  function useTemplate(id: string) {
    const prefill = applyTemplate(id);
    if (!prefill) return;
    setTemplateId(id);
    setChecklist(prefill.checklist);
    setForm((prev) => ({
      ...prev,
      title: prev.title.trim() ? prev.title : prefill.titleExample,
      description: prefill.description,
      expectedForm: prefill.expectedForm,
      targetAudience: prefill.targetAudience,
    }));
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setMessage("");
    try {
      for (const file of Array.from(files)) {
        if (attachments.length >= 9) {
          setMessage("附件最多 9 个");
          break;
        }
        const body = new FormData();
        body.append("file", file);
        const res = await fetch("/api/uploads", { method: "POST", body });
        const data = await res.json();
        if (!res.ok) {
          setMessage(data.error ?? "附件上传失败");
          break;
        }
        setAttachments((prev) => [
          ...prev,
          { url: data.data.url as string, name: data.data.name as string },
        ]);
      }
    } finally {
      setUploading(false);
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage("");

    if (form.description.trim().length < DESC_MIN) {
      setMessage(`需求描述至少 ${DESC_MIN} 字，写清现状、使用场景和期望效果`);
      return;
    }
    if (!commitmentAccepted) {
      setMessage("请先勾选并确认平台免责承诺");
      return;
    }

    setBusy(true);
    try {
      const res = await fetch("/api/needs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title,
          description: form.description,
          targetAudience: form.targetAudience || null,
          expectedForm: form.expectedForm || null,
          budgetNote: form.budgetNote || null,
          deadline: form.deadline ? new Date(form.deadline).toISOString() : null,
          attachments: attachments.map((a) => a.url),
          commitmentAccepted: true,
          publish: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "发布失败");
        return;
      }
      router.push(`/needs/${data.data.id as string}`);
    } finally {
      setBusy(false);
    }
  }

  const field =
    "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900";

  return (
    <form onSubmit={submit} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-slate-700">用模板起草</span>
          <span className="text-xs text-slate-400">套用后可直接改，不会覆盖已填标题</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {NEED_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => useTemplate(t.id)}
              className={
                "rounded-full border px-3 py-1.5 text-xs transition " +
                (templateId === t.id
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-300 text-slate-700 hover:border-slate-900")
              }
              title={t.hint}
            >
              {t.name}
            </button>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="title" className="text-sm font-medium text-slate-700">
          需求标题
        </label>
        <input
          id="title"
          value={form.title}
          onChange={(e) => update("title", e.target.value)}
          maxLength={60}
          placeholder="例：能自动把微信群里的会议通知整理成日程的工具"
          className={field}
        />
        <p className="mt-1 text-xs text-slate-400">5-60 字，一句话讲清要解决什么</p>
      </div>

      <div>
        <label htmlFor="description" className="text-sm font-medium text-slate-700">
          需求描述
        </label>
        <textarea
          id="description"
          value={form.description}
          onChange={(e) => update("description", e.target.value)}
          rows={8}
          placeholder="现在是怎么做的？哪里最麻烦？多久发生一次？希望达到什么效果？"
          className={field}
        />
        <p className="mt-1 text-xs text-slate-400">
          至少 {DESC_MIN} 字（当前 {form.description.trim().length} 字）
        </p>
        {checklist.length > 0 && (
          <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            {checklist.map((item) => (
              <li key={item}>· 发布前确认：{item}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <label htmlFor="audience" className="text-sm font-medium text-slate-700">
            目标人群
          </label>
          <input
            id="audience"
            value={form.targetAudience}
            onChange={(e) => update("targetAudience", e.target.value)}
            placeholder="例：经常开线上会的小团队"
            className={field}
          />
        </div>
        <div>
          <label htmlFor="form" className="text-sm font-medium text-slate-700">
            期望形态
          </label>
          <input
            id="form"
            value={form.expectedForm}
            onChange={(e) => update("expectedForm", e.target.value)}
            placeholder="例：网页工具 / 小程序 / 桌面插件"
            className={field}
          />
        </div>
      </div>

      <div>
        <label htmlFor="budgetNote" className="text-sm font-medium text-slate-700">
          备注（预算 / 报酬说明，选填）
        </label>
        <textarea
          id="budgetNote"
          value={form.budgetNote}
          onChange={(e) => update("budgetNote", e.target.value)}
          rows={3}
          maxLength={500}
          placeholder="例：预算 3000 元左右，可谈；或「无偿互助，愿意开源共享」；也可写希望的联系方式与时间。"
          className={field}
        />
        <p className="mt-1 text-xs text-slate-400">
          仅作信息展示，平台不代收代付、不托管、不担保（{form.budgetNote.length}/500）
        </p>
      </div>

      <div>
        <label htmlFor="deadline" className="text-sm font-medium text-slate-700">
          期望完成时间（选填）
        </label>
        <input
          id="deadline"
          type="datetime-local"
          value={form.deadline}
          onChange={(e) => update("deadline", e.target.value)}
          className={field}
        />
      </div>

      <div>
        <label htmlFor="attachments" className="text-sm font-medium text-slate-700">
          附件（可选）
        </label>
        <input
          id="attachments"
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp,application/pdf"
          disabled={uploading}
          onChange={(e) => void uploadFiles(e.target.files)}
          className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-2 file:text-sm file:text-white hover:file:bg-slate-700 disabled:opacity-50"
        />
        <p className="mt-1 text-xs text-slate-400">
          最多 9 个，单个不超过 5MB，支持 PNG / JPEG / WebP / PDF
          {uploading && "（上传中…）"}
        </p>
        {attachments.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-slate-600">
            {attachments.map((a) => (
              <li key={a.url} className="flex items-center justify-between gap-2">
                <a href={a.url} target="_blank" rel="noreferrer" className="truncate hover:underline">
                  {a.name}
                </a>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.url !== a.url))}
                  className="text-rose-600 hover:underline"
                >
                  移除
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
        <div className="text-sm font-semibold text-amber-900">{COMMITMENT_TITLE}</div>
        <ul className="mt-2 space-y-1.5 text-xs leading-5 text-amber-900/90">
          {COMMITMENT_ITEMS.map((item, index) => (
            <li key={item} className="flex gap-2">
              <span className="shrink-0">{index + 1}.</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm font-medium text-amber-900">
          <input
            type="checkbox"
            checked={commitmentAccepted}
            onChange={(e) => setCommitmentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-slate-900"
          />
          我已阅读并同意上述承诺，知悉一切交易与本平台无关
        </label>
      </section>

      {message && <p className="text-sm text-rose-600">{message}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? "发布中…" : "发布需求"}
        </button>
        <button
          type="button"
          onClick={() => router.back()}
          className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm hover:border-slate-900"
        >
          取消
        </button>
      </div>
    </form>
  );
}
