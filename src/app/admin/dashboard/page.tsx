import Link from "next/link";
import { NeedStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { displayMoney } from "@/lib/display";
import { LedgerQueryService } from "@/domain/ledger/query";
import { computeFunnel, percent } from "@/domain/admin/stats";

export const dynamic = "force-dynamic";

const MODE_TEXT: Record<string, string> = {
  CROWDFUND: "众筹",
  BOUNTY: "有偿悬赏",
  OPEN: "无偿认领",
};

/** 运营数据看板（F27）。 */
export default async function AdminDashboardPage() {
  let dbError = false;
  let escrow = "0";
  let metrics = { conversionRate: null as number | null, fundingRate: null as number | null, deliveryRate: null as number | null };
  let needsTotal = 0;
  let modeRows: Array<{ mode: string; count: number }> = [];
  let statusRows: Array<{ status: string; count: number }> = [];
  let usersTotal = 0;
  let kycVerified = 0;
  let projectsCompleted = 0;
  let projectsRefunded = 0;
  let avgRating: number | null = null;
  let reviewCount = 0;
  let activePledges = "0";

  try {
    const [
      total,
      byMode,
      byStatus,
      voted100,
      withPledges,
      funded,
      completed,
      refunded,
      users,
      kyc,
      ratingAgg,
      reviews,
      pledgeAgg,
      ledger,
    ] = await Promise.all([
      prisma.need.count(),
      prisma.need.groupBy({ by: ["mode"], _count: { _all: true } }),
      prisma.need.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.need.count({ where: { voteCount: { gte: 100 } } }),
      prisma.need.count({ where: { pledgedAmount: { gt: 0 } } }),
      prisma.need.count({
        where: {
          status: {
            in: [
              NeedStatus.BIDDING,
              NeedStatus.IN_PROGRESS,
              NeedStatus.ACCEPTING,
              NeedStatus.COMPLETED,
            ],
          },
        },
      }),
      prisma.project.count({ where: { status: "COMPLETED" } }),
      prisma.project.count({ where: { status: "REFUNDED" } }),
      prisma.user.count(),
      prisma.user.count({ where: { kycStatus: "VERIFIED" } }),
      prisma.review.aggregate({ _avg: { rating: true } }),
      prisma.review.count(),
      prisma.pledge.aggregate({
        where: { status: { in: ["FROZEN", "LOCKED"] } },
        _sum: { amount: true },
      }),
      new LedgerQueryService().overview(1),
    ]);

    needsTotal = total;
    modeRows = byMode.map((r) => ({ mode: r.mode, count: r._count._all }));
    statusRows = byStatus.map((r) => ({ status: r.status, count: r._count._all }));
    usersTotal = users;
    kycVerified = kyc;
    projectsCompleted = completed;
    projectsRefunded = refunded;
    avgRating = ratingAgg._avg.rating ?? null;
    reviewCount = reviews;
    activePledges = (pledgeAgg._sum.amount ?? 0n).toString();
    if (ledger.ok) escrow = ledger.value.escrowBalance;
    metrics = computeFunnel({
      needsVoted100: voted100,
      needsWithPledges: withPledges,
      needsFunded: funded,
      projectsCompleted: completed,
    });
  } catch {
    dbError = true;
  }

  const cards = [
    { label: "需求总数", value: `${needsTotal}`, hint: "含草稿" },
    { label: "托管余额", value: displayMoney(escrow), hint: "托管账户当前余额" },
    { label: "托管中承诺", value: displayMoney(activePledges), hint: "未放款/未退款" },
    { label: "注册用户", value: `${usersTotal}`, hint: `已实名 ${kycVerified}` },
    { label: "完成项目", value: `${projectsCompleted}`, hint: `退款项目 ${projectsRefunded}` },
    {
      label: "交付评分",
      value: avgRating === null ? "—" : avgRating.toFixed(1),
      hint: `共 ${reviewCount} 条评价`,
    },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">数据看板</h2>
          <p className="mt-1 text-xs text-slate-500">
            北极星指标：付费承诺转化率 = 有有效承诺的需求 / 获得 100+ 票的需求。
          </p>
        </div>
        <Link href="/admin/ledger" className="text-sm text-slate-600 underline">
          查看资金流水
        </Link>
      </div>

      {dbError && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，无法加载看板数据。
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">{c.label}</div>
            <div className="mt-1 text-xl font-semibold">{c.value}</div>
            <div className="mt-1 text-xs text-slate-400">{c.hint}</div>
          </div>
        ))}
      </div>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-700">转化漏斗</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {[
            { label: "热度 → 付费承诺", value: percent(metrics.conversionRate) },
            { label: "承诺 → 达标开工", value: percent(metrics.fundingRate) },
            { label: "开工 → 完成交付", value: percent(metrics.deliveryRate) },
          ].map((m) => (
            <div key={m.label} className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">{m.label}</div>
              <div className="mt-1 text-lg font-semibold">{m.value}</div>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-700">需求模式分布</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {modeRows.length === 0 && <li className="text-slate-400">暂无数据</li>}
            {modeRows.map((r) => (
              <li key={r.mode} className="flex items-center justify-between">
                <span className="text-slate-600">{MODE_TEXT[r.mode] ?? r.mode}</span>
                <span className="font-medium">{r.count}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-700">需求状态分布</h3>
          <ul className="mt-3 space-y-2 text-sm">
            {statusRows.length === 0 && <li className="text-slate-400">暂无数据</li>}
            {statusRows.map((r) => (
              <li key={r.status} className="flex items-center justify-between">
                <span className="text-slate-600">{r.status}</span>
                <span className="font-medium">{r.count}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
