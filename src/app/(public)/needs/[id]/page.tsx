import Link from "next/link";
import { notFound } from "next/navigation";
import { getSession } from "@/lib/auth";
import { NeedQueryService } from "@/domain/need/query";
import { StatusBadge } from "@/components/need/status-badge";
import { NeedActions } from "@/components/need/need-actions";
import { ProposalService } from "@/domain/proposal/service";
import type { ProposalView } from "@/domain/proposal/service";
import { ProposalForm } from "@/components/need/proposal-form";
import { SelectProposalButton } from "@/components/need/select-proposal-button";
import { ReportButton } from "@/components/need/report-button";
import { BuilderService } from "@/domain/builder/service";
import type { PublicBuilderCard } from "@/domain/builder/service";
import { displayMoney, displayDate, displayDateTime, daysLeft } from "@/lib/display";
import { NEED_STATUS_LABEL } from "@/domain/need/state-machine";
import { COMMITMENT_ITEMS } from "@/domain/need/commitment";
import { isImagePath } from "@/lib/uploads";

export const dynamic = "force-dynamic";

const PROPOSAL_STATUS_LABEL: Record<string, string> = {
  SUBMITTED: "待选定",
  SELECTED: "已选定",
  REJECTED: "未选上",
  WITHDRAWN: "已撤回",
};

export default async function NeedDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();

  let detail: Awaited<ReturnType<NeedQueryService["detail"]>> | null = null;
  try {
    detail = await new NeedQueryService().detail(id, session?.userId ?? null);
  } catch {
    return (
      <main className="mx-auto max-w-4xl px-6 py-12">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          数据库未连接，暂时无法加载需求详情。
        </div>
      </main>
    );
  }

  if (!detail || !detail.ok) notFound();
  const need = detail.value;
  const left = daysLeft(need.deadline);

  let proposals: ProposalView[] = [];
  try {
    const res = await new ProposalService().listByNeed(id);
    if (res.ok) proposals = res.value.items;
  } catch {
    proposals = [];
  }

  let builderCards: Record<string, PublicBuilderCard> = {};
  try {
    builderCards = await new BuilderService().publicCards(proposals.map((p) => p.builderId));
  } catch {
    builderCards = {};
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-10">
      <Link href="/needs" className="text-sm text-slate-500 hover:text-slate-900">
        ← 返回需求广场
      </Link>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={need.status} />
              <span className="text-xs text-slate-400">发起者 {need.requesterName}</span>
            </div>
            <h1 className="mt-2 text-2xl font-bold leading-8">{need.title}</h1>
            <p className="mt-1 text-xs text-slate-400">
              发布于 {displayDate(need.publishedAt)}
              {need.deadline ? ` · 期望完成 ${displayDate(need.deadline)}` : ""}
              {left !== null && left > 0 ? ` · 剩 ${left} 天` : ""}
            </p>
            {session && (
              <div className="mt-1">
                <ReportButton targetId={need.id} targetType="NEED" />
              </div>
            )}
          </div>

          <div className="flex flex-col items-end gap-2">
            {need.viewer.isRequester && <NeedActions needId={need.id} actions={need.actions} />}
          </div>
        </div>

        {need.autoCloseAt && (
          <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
            展示有效期：连续 {need.maxIdleDays} 天没有状态变化将自动关闭。
            {need.idleDaysLeft !== null && (
              <span className={need.idleDaysLeft <= 3 ? "font-medium text-rose-600" : ""}>
                {" "}
                当前还剩 {Math.max(need.idleDaysLeft, 0)} 天（{displayDate(need.autoCloseAt)} 到期）。
              </span>
            )}
            <span className="text-slate-400"> 状态每变化一次，有效期重新计算为 {need.maxIdleDays} 天。</span>
          </p>
        )}

        <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl bg-slate-50 p-4 text-sm md:grid-cols-3">
          <div>
            <div className="text-xs text-slate-500">已收到应征</div>
            <div className="mt-1 text-lg font-semibold">{proposals.length}</div>
          </div>
          <div>
            <div className="text-xs text-slate-500">当前状态</div>
            <div className="mt-1 text-sm font-medium text-slate-700">
              {NEED_STATUS_LABEL[need.status]}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">交易方式</div>
            <div className="mt-1 text-sm font-medium text-slate-700">双方自行协商</div>
          </div>
        </div>

        {need.budgetNote && (
          <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
            <div className="text-sm font-semibold text-amber-900">需求方备注（预算 / 报酬）</div>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-amber-900/90">
              {need.budgetNote}
            </p>
            <p className="mt-2 text-xs text-amber-700/80">
              以上内容由需求方填写，平台不代收、不代付、不托管、不担保。
            </p>
          </section>
        )}

        {(need.status === "COLLECTING" || proposals.length > 0) && (
          <section className="mt-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-700">应征方案（{proposals.length}）</h2>
              {need.status === "COLLECTING" && (
                <span className="text-xs text-slate-400">需求方对比后选定一个，双方自行联系</span>
              )}
            </div>

            {proposals.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">还没有人应征。</p>
            ) : (
              <div className="mt-3 space-y-3">
                {proposals.map((p) => (
                  <article
                    key={p.id}
                    className={`rounded-xl border p-4 ${
                      p.status === "SELECTED"
                        ? "border-emerald-400 bg-emerald-50/40"
                        : "border-slate-200"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{p.builderName}</span>
                          {builderCards[p.builderId]?.verified && (
                            <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">
                              已认证开发者
                            </span>
                          )}
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-600">
                            信誉 {p.builderReputation}
                          </span>
                          <span className="text-xs text-slate-500">
                            {PROPOSAL_STATUS_LABEL[p.status] ?? p.status}
                          </span>
                        </div>
                        {builderCards[p.builderId]?.headline && (
                          <div className="mt-1 text-xs text-slate-500">
                            {builderCards[p.builderId]?.headline}
                            {builderCards[p.builderId]?.skills.length ? (
                              <span className="ml-2 text-slate-400">
                                {builderCards[p.builderId]?.skills.slice(0, 4).join(" · ")}
                              </span>
                            ) : null}
                          </div>
                        )}
                        <div className="mt-1 text-sm text-slate-700">
                          {p.quote ? `预估费用 ${displayMoney(p.quote)}` : "费用面议"}
                          {p.durationDays ? ` · 工期 ${p.durationDays} 天` : ""}
                          {p.attachments.length > 0 ? ` · 附件 ${p.attachments.length} 个` : ""}
                        </div>
                        {p.contact && (
                          <div className="mt-1 text-xs text-slate-500">
                            联系方式：{p.contact}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        {need.viewer.isRequester &&
                          need.status === "COLLECTING" &&
                          p.status === "SUBMITTED" && (
                            <SelectProposalButton
                              needId={need.id}
                              proposalId={p.id}
                              builderName={p.builderName}
                            />
                          )}
                      </div>
                    </div>

                    <details className="mt-2 text-sm">
                      <summary className="cursor-pointer text-slate-500">查看应征详情</summary>
                      <div className="mt-2 space-y-2">
                        <div>
                          <div className="text-xs font-medium text-slate-500">需求理解</div>
                          <p className="whitespace-pre-wrap text-slate-700">{p.understanding}</p>
                        </div>
                        <div>
                          <div className="text-xs font-medium text-slate-500">实现思路</div>
                          <p className="whitespace-pre-wrap text-slate-700">{p.spec}</p>
                        </div>
                        {p.pastCases && (
                          <div>
                            <div className="text-xs font-medium text-slate-500">过往案例</div>
                            <p className="whitespace-pre-wrap text-slate-700">{p.pastCases}</p>
                          </div>
                        )}
                        {p.attachments.length > 0 && (
                          <div>
                            <div className="text-xs font-medium text-slate-500">
                              附件（{p.attachments.length}）
                            </div>
                            <div className="mt-1 grid gap-2 sm:grid-cols-3">
                              {p.attachments.map((a) => (
                                <div
                                  key={a}
                                  className="overflow-hidden rounded-lg border border-slate-200"
                                >
                                  {isImagePath(a) ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={a} alt="应征附件" className="h-24 w-full object-cover" />
                                  ) : (
                                    <a
                                      href={a}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="block truncate px-3 py-2 text-xs text-slate-600 hover:underline"
                                    >
                                      {a.split("/").pop()}
                                    </a>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </details>
                  </article>
                ))}
              </div>
            )}

            {need.viewer.canPropose && (
              <div className="mt-4">
                <ProposalForm needId={need.id} />
              </div>
            )}
            {need.viewer.loggedIn && !need.viewer.canPropose && need.viewer.hasProposed && (
              <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                你已提交过应征，可在控制台查看进度。
              </p>
            )}
            {!need.viewer.loggedIn && (
              <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
                <Link href="/login" className="underline">
                  登录
                </Link>
                后可以提交应征。
              </p>
            )}
          </section>
        )}

        <section className="mt-8">
          <h2 className="text-sm font-semibold text-slate-700">需求描述</h2>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-700">
            {need.description}
          </p>
        </section>

        {(need.targetAudience || need.expectedForm) && (
          <section className="mt-6 grid gap-4 md:grid-cols-2">
            {need.targetAudience && (
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">目标人群</div>
                <p className="mt-1 text-sm text-slate-700">{need.targetAudience}</p>
              </div>
            )}
            {need.expectedForm && (
              <div className="rounded-xl border border-slate-200 p-4">
                <div className="text-xs text-slate-500">期望形态</div>
                <p className="mt-1 text-sm text-slate-700">{need.expectedForm}</p>
              </div>
            )}
          </section>
        )}

        {need.attachments.length > 0 && (
          <section className="mt-6">
            <h2 className="text-sm font-semibold text-slate-700">附件</h2>
            <div className="mt-2 grid gap-3 sm:grid-cols-3">
              {need.attachments.map((a) => (
                <div key={a} className="overflow-hidden rounded-xl border border-slate-200">
                  {isImagePath(a) ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a} alt="需求附件" className="h-32 w-full object-cover" />
                  ) : (
                    <a
                      href={a}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-32 items-center justify-center px-2 text-xs text-slate-600 hover:underline"
                    >
                      查看附件（PDF）
                    </a>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="mt-6 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
          <div className="text-sm font-semibold text-amber-900">平台声明</div>
          <ul className="mt-2 space-y-1 text-xs leading-5 text-amber-900/90">
            {COMMITMENT_ITEMS.map((item) => (
              <li key={item}>· {item}</li>
            ))}
          </ul>
          {need.commitmentAcceptedAt && (
            <p className="mt-2 text-xs text-amber-700/80">
              需求方已于 {displayDateTime(need.commitmentAcceptedAt)} 确认上述承诺。
            </p>
          )}
        </section>
      </div>

      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6">
        <h2 className="text-sm font-semibold text-slate-700">生命周期</h2>
        <ol className="mt-4 space-y-4">
          {need.statusLogs.map((log) => (
            <li key={log.id} className="flex gap-3 text-sm">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-slate-300" />
              <div>
                <div className="text-slate-700">
                  {log.fromStatus ? `${NEED_STATUS_LABEL[log.fromStatus]} → ` : ""}
                  <span className="font-medium">{NEED_STATUS_LABEL[log.toStatus]}</span>
                </div>
                {log.reason && <div className="text-xs text-slate-500">{log.reason}</div>}
                <div className="text-xs text-slate-400">{displayDateTime(log.createdAt)}</div>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
