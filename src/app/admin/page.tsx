import Link from "next/link";
import { NeedStatus } from "@prisma/client";
import { prisma } from "@/infrastructure/prisma/client";

export const dynamic = "force-dynamic";

export default async function AdminHomePage() {
  let counts: Array<{ label: string; value: number }> = [];
  let pendingReports = 0;
  let pendingClues = 0;
  let pendingBuilders = 0;
  let dbError = false;

  try {
    const [collecting, inProgress, completed, closed, reports, clues, builders] =
      await Promise.all([
        prisma.need.count({ where: { status: NeedStatus.COLLECTING } }),
        prisma.need.count({ where: { status: NeedStatus.IN_PROGRESS } }),
        prisma.need.count({ where: { status: NeedStatus.COMPLETED } }),
        prisma.need.count({ where: { status: NeedStatus.CLOSED } }),
        prisma.report.count({ where: { status: "PENDING" } }),
        prisma.demandClue.count({ where: { status: "COLLECTED" } }),
        prisma.builderProfile.count({ where: { verifiedStatus: "PENDING" } }),
      ]);

    counts = [
      { label: "征集中", value: collecting },
      { label: "对接中", value: inProgress },
      { label: "已完成", value: completed },
      { label: "已关闭", value: closed },
    ];
    pendingReports = reports;
    pendingClues = clues;
    pendingBuilders = builders;
  } catch {
    dbError = true;
  }

  return (
    <div>
      {dbError && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，无法加载运营数据。
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">待处理举报</div>
          <div className="mt-2 text-2xl font-bold">{pendingReports}</div>
          <Link href="/admin/reports" className="mt-2 inline-block text-xs text-slate-500 underline">
            去处理
          </Link>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">待审开发者资料</div>
          <div className="mt-2 text-2xl font-bold">{pendingBuilders}</div>
          <Link href="/admin/builders" className="mt-2 inline-block text-xs text-slate-500 underline">
            去审核
          </Link>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="text-xs text-slate-500">需求线索</div>
          <div className="mt-2 text-2xl font-bold">{pendingClues}</div>
          <Link href="/admin/clues" className="mt-2 inline-block text-xs text-slate-500 underline">
            去查看
          </Link>
        </div>
      </div>

      <div className="mt-6 grid gap-3 md:grid-cols-4">
        {counts.map((c) => (
          <div key={c.label} className="rounded-xl border border-slate-200 bg-white p-4 text-center">
            <div className="text-xs text-slate-500">{c.label}</div>
            <div className="mt-1 text-xl font-semibold">{c.value}</div>
          </div>
        ))}
      </div>

      <p className="mt-6 rounded-xl bg-slate-50 p-4 text-xs leading-5 text-slate-500">
        平台只提供需求发布与展示，不经手资金、不参与交易。原「托管 / 账本 / 里程碑放款」能力已下线。
      </p>
    </div>
  );
}
