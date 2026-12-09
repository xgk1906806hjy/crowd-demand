import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { NeedService } from "@/domain/need/service";
import { StatusBadge } from "@/components/need/status-badge";
import type { NeedStatus } from "@prisma/client";
import { displayDate } from "@/lib/display";

export const dynamic = "force-dynamic";

interface MineItem {
  id: string;
  title: string;
  status: NeedStatus;
  statusLabel: string;
  budgetNote: string | null;
  proposalCount: number;
  publishedAt: string | null;
  lastActivityAt: string;
  idleDaysLeft: number | null;
  maxIdleDays: number;
  createdAt: string;
}

export default async function MyNeedsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  let items: MineItem[] = [];
  let dbError = false;
  try {
    const res = await new NeedService().listMine(session.userId);
    if (res.ok) items = res.value.items as unknown as MineItem[];
  } catch {
    dbError = true;
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">我的需求</h1>
          <p className="mt-1 text-sm text-slate-500">共 {items.length} 条</p>
        </div>
        <Link
          href="/console/needs/new"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm text-white hover:bg-slate-700"
        >
          发布需求
        </Link>
      </div>

      {dbError && (
        <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，暂时无法加载。
        </div>
      )}

      {!dbError && items.length === 0 && (
        <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
          还没有发布过需求。
        </div>
      )}

      <div className="mt-6 space-y-3">
        {items.map((item) => (
          <Link
            key={item.id}
            href={`/needs/${item.id}`}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 hover:border-slate-400"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <StatusBadge status={item.status} />
                <span className="text-xs text-slate-400">
                  {displayDate(item.publishedAt ?? item.createdAt)}
                </span>
              </div>
              <div className="mt-1 font-medium">{item.title}</div>
              <div className="mt-1 text-xs text-slate-500">
                收到 {item.proposalCount} 份应征
                {item.budgetNote ? ` · ${item.budgetNote.slice(0, 40)}` : ""}
              </div>
              <div className="mt-1 text-xs text-slate-400">
                {item.idleDaysLeft === null
                  ? item.status === "CLOSED"
                    ? "已关闭，可在详情页重新打开"
                    : "不参与自动关闭"
                  : `连续 ${item.maxIdleDays} 天无状态变化将自动关闭 · 还剩 ${Math.max(item.idleDaysLeft, 0)} 天`}
              </div>
            </div>
            <span className="shrink-0 text-sm text-slate-400">→</span>
          </Link>
        ))}
      </div>
    </main>
  );
}
