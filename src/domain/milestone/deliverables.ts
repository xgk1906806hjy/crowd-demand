/**
 * 里程碑交付物（F25）—— 纯校验。
 *
 * 交付物只接受三类可核验引用：站内上传文件、外部链接（含仓库）、纯文本说明。
 * 不抓取、不托管外部页面内容，只保存用户填写的名称与地址，避免侵权与内容风险。
 */
export const DELIVERABLE_LIMITS = {
  max: 9,
  nameMax: 60,
  noteMax: 300,
  urlMax: 500,
} as const;

export const DELIVERABLE_KINDS = ["FILE", "LINK", "REPO", "TEXT"] as const;
export type DeliverableKind = (typeof DELIVERABLE_KINDS)[number];

export interface Deliverable {
  kind: DeliverableKind;
  name: string;
  url: string | null;
  note: string | null;
}

export const DELIVERABLE_KIND_LABEL: Record<DeliverableKind, string> = {
  FILE: "站内文件",
  LINK: "演示链接",
  REPO: "代码仓库",
  TEXT: "文字说明",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isKind(value: unknown): value is DeliverableKind {
  return typeof value === "string" && (DELIVERABLE_KINDS as readonly string[]).includes(value);
}

function validUrl(raw: string): boolean {
  if (raw.startsWith("/api/files/")) return true;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export type NormalizeDeliverablesResult =
  | { ok: true; value: Deliverable[] }
  | { ok: false; error: string };

export function normalizeDeliverables(input: unknown): NormalizeDeliverablesResult {
  if (input == null) return { ok: true, value: [] };
  if (!Array.isArray(input)) return { ok: false, error: "交付物格式不正确" };
  if (input.length > DELIVERABLE_LIMITS.max) {
    return { ok: false, error: `交付物最多 ${DELIVERABLE_LIMITS.max} 项` };
  }

  const out: Deliverable[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return { ok: false, error: "交付物格式不正确" };
    const item = raw as Record<string, unknown>;
    const name = text(item.name);
    const url = text(item.url);
    const note = text(item.note);
    const kind: DeliverableKind = isKind(item.kind) ? item.kind : url ? "LINK" : "TEXT";

    if (!name) return { ok: false, error: "每项交付物都要填写名称" };
    if (Array.from(name).length > DELIVERABLE_LIMITS.nameMax) {
      return { ok: false, error: `交付物名称不得超过 ${DELIVERABLE_LIMITS.nameMax} 字` };
    }
    if (Array.from(note).length > DELIVERABLE_LIMITS.noteMax) {
      return { ok: false, error: `交付物说明不得超过 ${DELIVERABLE_LIMITS.noteMax} 字` };
    }

    if (kind === "TEXT") {
      if (!note) return { ok: false, error: `「${name}」是文字说明，需要填写内容` };
      out.push({ kind, name, url: null, note });
      continue;
    }

    if (!url) return { ok: false, error: `「${name}」缺少链接` };
    if (url.length > DELIVERABLE_LIMITS.urlMax) {
      return { ok: false, error: `「${name}」链接过长` };
    }
    if (!validUrl(url)) {
      return { ok: false, error: `「${name}」链接必须是 http/https 或站内文件地址` };
    }
    out.push({ kind, name, url, note: note || null });
  }

  return { ok: true, value: out };
}

/** 读取数据库 Json 字段时做宽松解析，脏数据不影响页面渲染。 */
export function parseStoredDeliverables(value: unknown): Deliverable[] {
  const res = normalizeDeliverables(value);
  return res.ok ? res.value : [];
}
