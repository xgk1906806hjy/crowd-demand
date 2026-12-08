import Link from "next/link";
import { BuilderService } from "@/domain/builder/service";
import type { BuilderProfileView } from "@/domain/builder/service";
import { BuilderReviewButtons } from "@/components/admin/builder-review-buttons";

export const dynamic = "force-dynamic";

const STATUS_TEXT: Record<string, string> = {
  PENDING: "待审核",
  VERIFIED: "已认证",
  REJECTED: "未通过",
};

/** 开发者资料审核（F24）。 */
export default async function AdminBuildersPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const { status } = await searchParams;
  const filter = status === "PENDING" || status === "VERIFIED" || status === "REJECTED" ? status : undefined;

  let rows: BuilderProfileView[] = [];
  let dbError = false;
  try {
    const res = await new BuilderService().listForAdmin(filter);
    if (res.ok) rows = res.value;
  } catch {
    dbError = true;
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">开发者资料审核</h2>
          <p className="mt-1 text-xs text-slate-500">
            认证只核验资料真实性，不代表平台对交付能力作担保。
          </p>
        </div>
        <div className="flex gap-2 text-sm">
          {[
            { label: "全部", value: undefined },
            { label: "待审核", value: "PENDING" },
            { label: "已认证", value: "VERIFIED" },
            { label: "未通过", value: "REJECTED" },
          ].map((f) => (
            <Link
              key={f.label}
              href={f.value ? `/admin/builders?status=${f.value}` : "/admin/builders"}
              className={
                "rounded-lg border px-3 py-1.5 " +
                (filter === f.value
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-300 text-slate-600 hover:border-slate-900")
              }
            >
              {f.label}
            </Link>
          ))}
        </div>
      </div>

      {dbError && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，无法加载开发者资料。
        </div>
      )}

      <div className="mt-4 space-y-3">
        {rows.length === 0 && !dbError && (
          <p className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            暂无资料。
          </p>
        )}
        {rows.map((p) => (
          <article key={p.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{p.nickname}</span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                    {STATUS_TEXT[p.verifiedStatus] ?? p.verifiedStatus}
                  </span>
                </div>
                {p.headline && <p className="mt-1 text-sm text-slate-700">{p.headline}</p>}
                {p.skills.length > 0 && (
                  <p className="mt-1 text-xs text-slate-500">{p.skills.join(" · ")}</p>
                )}
                {p.bio && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-600">{p.bio}</p>}
                {p.portfolioUrl && (
                  <a
                    href={p.portfolioUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1 inline-block text-xs text-slate-500 underline"
                  >
                    主页链接
                  </a>
                )}
                {p.items.length > 0 && (
                  <ul className="mt-2 space-y-1 text-xs text-slate-600">
                    {p.items.map((item) => (
                      <li key={item.id}>
                        · {item.title}
                        {item.url && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-1 underline"
                          >
                            查看
                          </a>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {p.reviewNote && (
                  <p className="mt-2 text-xs text-rose-600">上次意见：{p.reviewNote}</p>
                )}
              </div>
              {p.verifiedStatus !== "VERIFIED" && <BuilderReviewButtons profileId={p.id} />}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
