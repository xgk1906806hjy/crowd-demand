/**
 * 开发者资料与作品集（F24）—— 纯校验/归一逻辑。
 *
 * 资料由用户自助填写，运营审核后展示「已认证开发者」徽标；审核只针对资料真实性，
 * 不代表平台对交付能力的担保。作品集链接只允许 http(s)，禁止 javascript: 等协议。
 */
export const BUILDER_LIMITS = {
  headlineMax: 60,
  bioMax: 1000,
  skillsMax: 12,
  skillMin: 1,
  skillMax: 20,
  itemsMax: 6,
  itemTitleMax: 60,
  itemDescMax: 300,
  urlMax: 300,
} as const;

export interface PortfolioItemInput {
  title?: unknown;
  description?: unknown;
  url?: unknown;
  imageUrl?: unknown;
}

export interface ProfileInput {
  headline?: unknown;
  bio?: unknown;
  skills?: unknown;
  portfolioUrl?: unknown;
  items?: unknown;
}

export interface NormalizedProfile {
  headline: string | null;
  bio: string | null;
  skills: string[];
  portfolioUrl: string | null;
  items: Array<{
    title: string;
    description: string | null;
    url: string | null;
    imageUrl: string | null;
  }>;
}

export type NormalizeResult =
  | { ok: true; value: NormalizedProfile }
  | { ok: false; error: string };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 只接受 http/https 绝对地址；返回 null 表示空，返回 false 表示非法。 */
export function normalizeUrl(value: unknown): string | null | false {
  const raw = text(value);
  if (!raw) return null;
  if (raw.length > BUILDER_LIMITS.urlMax) return false;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    return url.toString();
  } catch {
    return false;
  }
}

export function normalizeSkills(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,，、]/) : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const skill = text(item);
    if (!skill) continue;
    if (Array.from(skill).length > BUILDER_LIMITS.skillMax) continue;
    const key = skill.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(skill);
    if (out.length >= BUILDER_LIMITS.skillsMax) break;
  }
  return out;
}

export function normalizeProfileInput(input: ProfileInput): NormalizeResult {
  const headline = text(input.headline);
  const bio = text(input.bio);
  if (Array.from(headline).length > BUILDER_LIMITS.headlineMax) {
    return { ok: false, error: `一句话介绍不得超过 ${BUILDER_LIMITS.headlineMax} 字` };
  }
  if (Array.from(bio).length > BUILDER_LIMITS.bioMax) {
    return { ok: false, error: `个人介绍不得超过 ${BUILDER_LIMITS.bioMax} 字` };
  }

  const portfolioUrl = normalizeUrl(input.portfolioUrl);
  if (portfolioUrl === false) {
    return { ok: false, error: "主页链接必须是 http/https 地址" };
  }

  const rawItems = Array.isArray(input.items) ? input.items : [];
  if (rawItems.length > BUILDER_LIMITS.itemsMax) {
    return { ok: false, error: `作品集最多 ${BUILDER_LIMITS.itemsMax} 条` };
  }

  const items: NormalizedProfile["items"] = [];
  for (const raw of rawItems) {
    const item = (raw ?? {}) as PortfolioItemInput;
    const title = text(item.title);
    if (!title) continue; // 空行忽略
    if (Array.from(title).length > BUILDER_LIMITS.itemTitleMax) {
      return { ok: false, error: `作品标题不得超过 ${BUILDER_LIMITS.itemTitleMax} 字` };
    }
    const description = text(item.description);
    if (Array.from(description).length > BUILDER_LIMITS.itemDescMax) {
      return { ok: false, error: `作品说明不得超过 ${BUILDER_LIMITS.itemDescMax} 字` };
    }
    const url = normalizeUrl(item.url);
    const imageUrl = normalizeUrl(item.imageUrl);
    if (url === false) return { ok: false, error: `作品「${title}」链接必须是 http/https 地址` };
    if (imageUrl === false) {
      return { ok: false, error: `作品「${title}」图片必须是 http/https 地址` };
    }
    items.push({
      title,
      description: description || null,
      url,
      imageUrl,
    });
  }

  return {
    ok: true,
    value: {
      headline: headline || null,
      bio: bio || null,
      skills: normalizeSkills(input.skills),
      portfolioUrl,
      items,
    },
  };
}

export const VERIFY_STATUS_LABEL: Record<string, string> = {
  PENDING: "待审核",
  VERIFIED: "已认证",
  REJECTED: "未通过",
};
