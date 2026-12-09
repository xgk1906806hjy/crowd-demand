import Link from "next/link";
import { ClueCategory } from "@prisma/client";
import {
  CLUE_CATEGORIES,
  CLUE_CATEGORY_LABEL,
  ClueService,
  parseClueCategory,
  type ClueCategoryCounts,
  type ClueView,
} from "@/domain/clue/service";
import { displayDateTime } from "@/lib/display";

export const dynamic = "force-dynamic";

/** 分类徽标配色：技术类偏蓝、大众类偏绿、其他偏灰。 */
const CATEGORY_BADGE: Record<ClueCategory, string> = {
  [ClueCategory.TECH]: "bg-sky-50 text-sky-700 ring-sky-200",
  [ClueCategory.DAILY]: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  [ClueCategory.OTHER]: "bg-slate-100 text-slate-600 ring-slate-200",
};

export default async function TrendingPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const sp = await searchParams;
  const active = parseClueCategory(sp.c);

  let items: ClueView[] = [];
  let counts: ClueCategoryCounts = { TECH: 0, DAILY: 0, OTHER: 0 };
  let dbError = false;
  try {
    const service = new ClueService();
    [items, counts] = await Promise.all([service.top(30, active), service.categoryCounts()]);
  } catch {
    dbError = true;
  }

  const total = counts.TECH + counts.DAILY + counts.OTHER;
  const tabs: Array<{ key: string; label: string; count: number; href: string }> = [
    { key: "", label: "全部", count: total, href: "/trending" },
    ...CLUE_CATEGORIES.map((c) => ({
      key: c,
      label: CLUE_CATEGORY_LABEL[c],
      count: counts[c],
      href: `/trending?c=${c}`,
    })),
  ];

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <h1 className="text-2xl font-bold">需求热榜</h1>
      <p className="mt-1 text-sm text-slate-500">
        平台定时采集公开渠道里的需求表达，同一痛点自动合并计数，按「提及人数」排序。
        需求不限于技术工具——想要什么、想干什么、遇到什么问题想解决，都算需求。
        只保留公开内容与来源链接，不存储个人信息。
      </p>

      {!dbError && (
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {tabs.map((t) => {
            const isActive = (t.key || undefined) === active;
            return (
              <Link
                key={t.key || "all"}
                href={t.href}
                className={
                  "rounded-full px-3 py-1 text-sm ring-1 transition " +
                  (isActive
                    ? "bg-slate-900 text-white ring-slate-900"
                    : "bg-white text-slate-600 ring-slate-200 hover:ring-slate-400")
                }
              >
                {t.label}
                <span className={isActive ? "ml-1.5 text-slate-300" : "ml-1.5 text-slate-400"}>
                  {t.count}
                </span>
              </Link>
            );
          })}
        </div>
      )}

      {dbError && (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，暂时无法加载。
        </div>
      )}

      {!dbError && items.length === 0 && (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
          {active
            ? `「${CLUE_CATEGORY_LABEL[active]}」下还没有线索，换个分类看看，或等采集任务跑一轮。`
            : "还没有采集到需求线索。采集任务每小时自动运行，运营也可在后台手动触发。"}
        </div>
      )}

      <ol className="mt-6 space-y-3">
        {items.map((item, idx) => (
          <li
            key={item.id}
            className="rounded-xl border border-slate-200 bg-white p-4"
          >
            <div className="flex items-start gap-4">
              <span
                className={
                  "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold " +
                  (idx === 0
                    ? "bg-amber-100 text-amber-700"
                    : idx === 1
                      ? "bg-slate-200 text-slate-700"
                      : idx === 2
                        ? "bg-orange-100 text-orange-700"
                        : "bg-slate-100 text-slate-500")
                }
              >
                {idx + 1}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.title}</span>
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-xs ring-1 " +
                      (CATEGORY_BADGE[item.category] ?? CATEGORY_BADGE.OTHER)
                    }
                  >
                    {item.categoryLabel}
                  </span>
                  {item.status === "FEATURED" && (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 ring-1 ring-emerald-200">
                      运营收录
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-slate-600">{item.summary}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                  <span className="font-semibold text-slate-900">
                    {item.mentionerCount} 人提及
                  </span>
                  <span>共 {item.mentionCount} 次</span>
                  <span>最近 {displayDateTime(item.lastSeenAt)}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    来源：
                    {item.sources.map((s) => (
                      <a
                        key={s.sourceKey}
                        href={s.url}
                        target="_blank"
                        rel="noreferrer"
                        className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600 hover:bg-slate-200"
                      >
                        {s.name} ↗
                      </a>
                    ))}
                  </span>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ol>

      <p className="mt-8 text-sm text-slate-500">
        看到你也有的痛点？<Link href="/console" className="text-slate-900 underline">去控制台发布成正式需求</Link>
        ，让更多需要它的人看到。
      </p>
    </main>
  );
}
