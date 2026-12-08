import Link from "next/link";
import { NeedStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";
import { NEED_STATUS_LABEL } from "@/domain/need/state-machine";
import { computeFunnel, percent } from "@/domain/admin/stats";

export const dynamic = "force-dynamic";

/** 运营数据看板（F27 / F34）。 */
export default async function AdminDashboardPage() {
  let dbError = false;
  let metrics = {
    proposalRate: null as number | null,
    matchRate: null as number | null,
    completionRate: null as number | null,
  };
  let needsTotal = 0;
  let statusRows: Array<{ status: string; count: number }> = [];
  let usersTotal = 0;
  let kycVerified = 0;
  let builders = 0;
  let proposalsTotal = 0;

  try {
    const [total, byStatus, users, kyc, builderCount, proposals, withProposals, matched, completed] =
      await Promise.all([
        prisma.need.count({ where: { status: { not: NeedStatus.DRAFT } } }),
        prisma.need.groupBy({ by: ["status"], _count: { _all: true } }),
        prisma.user.count(),
        prisma.user.count({ where: { kycStatus: "VERIFIED" } }),
        prisma.builderProfile.count({ where: { verifiedStatus: "VERIFIED" } }),
        prisma.proposal.count(),
        prisma.need.count({ where: { proposals: { some: {} } } }),
        prisma.need.count({
          where: { status: { in: [NeedStatus.IN_PROGRESS, NeedStatus.COMPLETED] } },
        }),
        prisma.need.count({ where: { status: NeedStatus.COMPLETED } }),
      ]);

    needsTotal = total;
    statusRows = byStatus.map((r) => ({ status: r.status, count: r._count._all }));
    usersTotal = users;
    kycVerified = kyc;
    builders = builderCount;
    proposalsTotal = proposals;
    metrics = computeFunnel({
      needsTotal: total,
      needsWithProposals: withProposals,
      needsMatched: matched,
      needsCompleted: completed,
    });
  } catch {
    dbError = true;
  }

  const cards = [
    { label: "已发布需求", value: `${needsTotal}`, hint: "不含草稿" },
    { label: "收到应征", value: `${proposalsTotal}`, hint: "开发者提交的方案总数" },
    { label: "注册用户", value: `${usersTotal}`, hint: `已实名 ${kycVerified}` },
    { label: "认证开发者", value: `${builders}`, hint: "运营审核通过" },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">数据看板</h2>
          <p className="mt-1 text-xs text-slate-500">
            口径：发布 → 收到应征 → 选定对接 → 完成。平台不涉及交易与资金。
          </p>
        </div>
        <Link href="/admin/needs" className="text-sm text-slate-600 underline">
          管理需求
        </Link>
      </div>

      {dbError && (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，无法加载看板数据。
        </div>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs text-slate-500">{c.label}</div>
            <div className="mt-1 text-xl font-semibold">{c.value}</div>
            <div className="mt-1 text-xs text-slate-400">{c.hint}</div>
          </div>
        ))}
      </div>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-700">需求流转漏斗</h3>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {[
            { label: "发布 → 收到应征", value: percent(metrics.proposalRate) },
            { label: "有应征 → 选定对接", value: percent(metrics.matchRate) },
            { label: "选定 → 完成", value: percent(metrics.completionRate) },
          ].map((m) => (
            <div key={m.label} className="rounded-lg bg-slate-50 p-3">
              <div className="text-xs text-slate-500">{m.label}</div>
              <div className="mt-1 text-lg font-semibold">{m.value}</div>
            </div>
          ))}
        </div>
      </section>

      <section className="mt-6 rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-700">需求状态分布</h3>
        <ul className="mt-3 space-y-2 text-sm">
          {statusRows.length === 0 && <li className="text-slate-400">暂无数据</li>}
          {statusRows.map((r) => (
            <li key={r.status} className="flex items-center justify-between">
              <span className="text-slate-600">
                {NEED_STATUS_LABEL[r.status as NeedStatus] ?? r.status}
              </span>
              <span className="font-medium">{r.count}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
