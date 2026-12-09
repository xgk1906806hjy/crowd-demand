"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  needId: string;
}

interface Attachment {
  url: string;
  name: string;
}

const MAX_ATTACHMENTS = 9;

/** 提交应征方案（F12）：只做信息对接，平台不代收代付。 */
export function ProposalForm({ needId }: Props) {
  const router = useRouter();
  const [form, setForm] = useState({
    understanding: "",
    spec: "",
    quoteYuan: "",
    durationDays: "",
    pastCases: "",
    contact: "",
  });
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  function update(key: keyof typeof form, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function uploadFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setUploading(true);
    setMessage("");
    try {
      for (const file of Array.from(files)) {
        if (attachments.length >= MAX_ATTACHMENTS) {
          setMessage(`附件最多 ${MAX_ATTACHMENTS} 个`);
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
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/needs/${needId}/proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          understanding: form.understanding,
          spec: form.spec,
          quoteYuan: form.quoteYuan || null,
          durationDays: form.durationDays || null,
          pastCases: form.pastCases || null,
          contact: form.contact || null,
          attachments: attachments.map((a) => a.url),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMessage(data.error ?? "提交失败");
        return;
      }
      setMessage("应征已提交，需求方会看到你的方案");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  const field =
    "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-slate-900";

  return (
    <form onSubmit={submit} className="rounded-xl border border-violet-200 bg-violet-50/40 p-4">
      <div className="text-sm font-semibold text-slate-800">我要应征这个需求</div>
      <p className="mt-1 text-xs text-slate-500">
        同一需求只能提交一份应征。平台只负责展示，沟通与交易由双方自行完成。
      </p>

      <div className="mt-3 space-y-3">
        <div>
          <label htmlFor="understanding" className="text-xs font-medium text-slate-600">
            需求理解（≥30 字）
          </label>
          <textarea
            id="understanding"
            rows={3}
            value={form.understanding}
            onChange={(e) => update("understanding", e.target.value)}
            placeholder="你怎么理解这个痛点？谁会用它？"
            className={field}
          />
        </div>
        <div>
          <label htmlFor="spec" className="text-xs font-medium text-slate-600">
            实现思路（≥50 字）
          </label>
          <textarea
            id="spec"
            rows={5}
            value={form.spec}
            onChange={(e) => update("spec", e.target.value)}
            placeholder="技术方案、功能范围、交付物、验收方式"
            className={field}
          />
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <div>
            <label htmlFor="quote" className="text-xs font-medium text-slate-600">
              预估费用（元，选填）
            </label>
            <input
              id="quote"
              value={form.quoteYuan}
              onChange={(e) => update("quoteYuan", e.target.value)}
              inputMode="decimal"
              placeholder="留空表示面议"
              className={field}
            />
          </div>
          <div>
            <label htmlFor="duration" className="text-xs font-medium text-slate-600">
              预计工期（天，选填）
            </label>
            <input
              id="duration"
              value={form.durationDays}
              onChange={(e) => update("durationDays", e.target.value)}
              inputMode="numeric"
              placeholder="留空表示待沟通"
              className={field}
            />
          </div>
        </div>
        <div>
          <label htmlFor="contact" className="text-xs font-medium text-slate-600">
            联系方式（选填）
          </label>
          <input
            id="contact"
            value={form.contact}
            onChange={(e) => update("contact", e.target.value)}
            placeholder="微信 / 邮箱 / 手机号，便于需求方联系你"
            className={field}
          />
        </div>
        <div>
          <label htmlFor="pastCases" className="text-xs font-medium text-slate-600">
            过往案例（选填）
          </label>
          <textarea
            id="pastCases"
            rows={2}
            value={form.pastCases}
            onChange={(e) => update("pastCases", e.target.value)}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="proposal-attachments" className="text-xs font-medium text-slate-600">
            附件（选填）
          </label>
          <input
            id="proposal-attachments"
            type="file"
            multiple
            accept="image/png,image/jpeg,image/webp,application/pdf"
            disabled={uploading || busy}
            onChange={(e) => void uploadFiles(e.target.files)}
            className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-violet-600 file:px-3 file:py-2 file:text-sm file:text-white hover:file:bg-violet-700 disabled:opacity-50"
          />
          <p className="mt-1 text-xs text-slate-400">
            最多 {MAX_ATTACHMENTS} 个，单个不超过 5MB，支持 PNG / JPEG / WebP / PDF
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
      </div>

      {message && <p className="mt-2 text-sm text-violet-700">{message}</p>}

      <button
        type="submit"
        disabled={busy}
        className="mt-3 rounded-lg bg-violet-600 px-5 py-2 text-sm font-medium text-white hover:bg-violet-700 disabled:opacity-50"
      >
        {busy ? "提交中…" : "提交应征"}
      </button>
    </form>
  );
}
