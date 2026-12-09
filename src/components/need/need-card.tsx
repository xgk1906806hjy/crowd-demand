import Link from "next/link";
import type { NeedListItemView } from "@/domain/need/query";
import { StatusBadge } from "@/components/need/status-badge";
import { daysLeft } from "@/lib/display";

export function NeedCard({ item }: { item: NeedListItemView }) {
  const left = daysLeft(item.deadline);
  const idle = item.idleDaysLeft;

  return (
    <Link
      href={`/needs/${item.id}`}
      className="block rounded-xl border border-slate-200 bg-white p-5 transition hover:border-slate-400"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-semibold leading-6">{item.title}</h3>
        <StatusBadge status={item.status} />
      </div>

      <p className="mt-2 line-clamp-2 text-sm text-slate-600">{item.summary}</p>

      {item.budgetNote ? (
        <div className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          <span className="font-medium text-slate-700">备注：</span>
          <span className="line-clamp-2">{item.budgetNote}</span>
        </div>
      ) : null}

      <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
        <span className="flex items-center gap-2">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
            {item.proposalCount} 份应征
          </span>
          {idle !== null && idle <= 7 && (
            <span className={idle <= 3 ? "text-rose-600" : "text-amber-600"}>
              {idle > 0 ? `${idle} 天后自动关闭` : "即将自动关闭"}
            </span>
          )}
        </span>
        <span className="flex items-center gap-3">
          <span>{item.requesterName}</span>
          {left !== null && (
            <span className={left <= 3 ? "text-rose-600" : ""}>
              {left > 0 ? `剩 ${left} 天` : "已截止"}
            </span>
          )}
        </span>
      </div>
    </Link>
  );
}
