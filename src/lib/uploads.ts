import path from "node:path";

/**
 * 附件存储（F04 / F25 前置）—— MVP 落本地磁盘，通过受控路由读取。
 * 生产可换成对象存储：只需替换本文件的读写实现，业务层无感。
 */

export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;

export const MIME_EXT: Readonly<Record<string, string>> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
};

export const EXT_MIME: Readonly<Record<string, string>> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".pdf": "application/pdf",
};

/** 只接受服务端生成的 UUID 文件名，避免路径穿越。 */
export const FILE_NAME_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|pdf)$/;

/** 附件最大数量（需求与应征共用）。 */
export const MAX_ATTACHMENTS = 9;

/**
 * 附件地址白名单：只接受本站上传接口生成的路径。
 *
 * 需求与应征的附件都会在详情页渲染成 <img src> 或 <a href>，若接受任意外链或
 * `javascript:` 协议，就会变成存储型 XSS 与钓鱼入口。因此这里做严格白名单，
 * 而不是「非空字符串即可」。
 */
export const ATTACHMENT_URL_RE =
  /^\/api\/files\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|pdf)$/;

export function isValidAttachmentUrl(url: string): boolean {
  return ATTACHMENT_URL_RE.test(url);
}

/** 校验附件数组；合法返回 null，否则返回面向用户的错误文案。 */
export function validateAttachments(
  list: readonly string[],
  max: number = MAX_ATTACHMENTS,
): string | null {
  if (list.length > max) return `附件最多 ${max} 个`;
  for (const a of list) {
    if (typeof a !== "string" || a.length === 0) return "附件标识不合法";
    if (!isValidAttachmentUrl(a)) return "附件地址不合法，仅支持本站上传的文件";
  }
  return null;
}

export function uploadDir(): string {
  const configured = process.env.UPLOAD_DIR?.trim();
  return configured || path.join(process.cwd(), "storage", "uploads");
}

export function isImagePath(url: string): boolean {
  return /\.(png|jpg|jpeg|webp)$/i.test(url);
}
