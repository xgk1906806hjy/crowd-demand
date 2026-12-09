import { describe, it, expect, vi, beforeEach } from "vitest";
import { NeedStatus, ProposalStatus, UserRole } from "@prisma/client";
import { ProposalService } from "@/domain/proposal/service";

vi.mock("@/domain/shared/audit", () => ({ writeAudit: vi.fn().mockResolvedValue({}) }));

type MemNeed = { id: string; status: NeedStatus; requesterId: string };
type MemProposal = {
  id: string;
  needId: string;
  builderId: string;
  understanding: string;
  spec: string;
  quote: bigint | null;
  durationDays: number | null;
  pastCases: string | null;
  contact: string | null;
  attachments: string[];
  status: ProposalStatus;
  createdAt: Date;
};

function makeDb() {
  const users = new Map<string, { id: string; roles: UserRole[] }>();
  const needs = new Map<string, MemNeed>();
  const proposals = new Map<string, MemProposal>();
  let pid = 0;

  const db = {
    user: {
      findUnique: async ({ where }: { where: { id?: string } }) =>
        where.id ? (users.get(where.id) ?? null) : null,
    },
    need: {
      findUnique: async ({ where }: { where: { id: string } }) => needs.get(where.id) ?? null,
      // F35 到期兜底扫描：测试数据均未到期，直接返回空
      findMany: async () => [],
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status?: NeedStatus };
        data: Partial<MemNeed>;
      }) => {
        const n = needs.get(where.id);
        if (!n) return { count: 0 };
        if (where.status && n.status !== where.status) return { count: 0 };
        Object.assign(n, data);
        return { count: 1 };
      },
    },
    proposal: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; needId_builderId?: { needId: string; builderId: string } };
      }) => {
        if (where.id) return proposals.get(where.id) ?? null;
        if (where.needId_builderId) {
          const { needId, builderId } = where.needId_builderId;
          for (const p of proposals.values()) {
            if (p.needId === needId && p.builderId === builderId) return p;
          }
        }
        return null;
      },
      findMany: async ({ where }: { where: { needId?: string; builderId?: string } }) =>
        [...proposals.values()].filter(
          (p) =>
            (where.needId === undefined || p.needId === where.needId) &&
            (where.builderId === undefined || p.builderId === where.builderId),
        ),
      create: async ({ data }: { data: Omit<MemProposal, "id" | "createdAt"> }) => {
        const p: MemProposal = { id: `p${++pid}`, createdAt: new Date(), ...data };
        proposals.set(p.id, p);
        return p;
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<MemProposal> }) => {
        const p = proposals.get(where.id);
        if (!p) throw new Error("proposal not found");
        Object.assign(p, data);
        return p;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { needId: string; id?: { not: string }; status?: ProposalStatus };
        data: Partial<MemProposal>;
      }) => {
        let count = 0;
        for (const p of proposals.values()) {
          if (p.needId !== where.needId) continue;
          if (where.id?.not && p.id === where.id.not) continue;
          if (where.status && p.status !== where.status) continue;
          Object.assign(p, data);
          count += 1;
        }
        return { count };
      },
    },
    needStatusLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "l1", ...data }),
    },
    cronState: {
      findUnique: async () => null,
      upsert: async ({ where, update }: { where: { key: string }; update: { lastRunAt: Date } }) => ({
        key: where.key,
        lastRunAt: update.lastRunAt,
      }),
    },
    $transaction: async (arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: unknown) => Promise<unknown>)(db)
        : Promise.all(arg as Promise<unknown>[]),
  };

  return { db, users, needs, proposals };
}

const validInput = {
  understanding: "这是一个把会议通知自动整理成日程的需求，目标用户是小团队，需要稳定识别时间地点。",
  spec: "用 Next.js 做一个网页工具，支持粘贴文本解析、批量导入、导出 ics 文件，并提供简单的使用说明与验收样例。",
  quote: null as bigint | null,
  durationDays: null as number | null,
};

describe("ProposalService 提交应征（F12 / F34）", () => {
  let ctx: ReturnType<typeof makeDb>;
  let service: ProposalService;

  beforeEach(() => {
    ctx = makeDb();
    service = new ProposalService(ctx.db as never);
    ctx.users.set("requester", { id: "requester", roles: [UserRole.REQUESTER] });
    ctx.users.set("builder", { id: "builder", roles: [UserRole.BUILDER] });
    ctx.needs.set("n1", {
      id: "n1",
      status: NeedStatus.COLLECTING,
      requesterId: "requester",
    });
  });

  it("需求不存在时拒绝", async () => {
    const res = await service.submit("builder", "nope", validInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("NOT_FOUND");
  });

  it("不能对自己发布的需求提交应征", async () => {
    const res = await service.submit("requester", "n1", validInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
  });

  it("非征集中状态不能提交应征", async () => {
    ctx.needs.get("n1")!.status = NeedStatus.IN_PROGRESS;
    const res = await service.submit("builder", "n1", validInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });

  it("同一需求不能重复提交", async () => {
    await service.submit("builder", "n1", validInput);
    const res = await service.submit("builder", "n1", validInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("CONFLICT");
  });

  it("需求理解过短被拒绝", async () => {
    const res = await service.submit("builder", "n1", { ...validInput, understanding: "太短" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("实现思路过短被拒绝", async () => {
    const res = await service.submit("builder", "n1", { ...validInput, spec: "太短" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("预估费用必须大于 0（留空表示面议）", async () => {
    const res = await service.submit("builder", "n1", { ...validInput, quote: 0n });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("工期越界被拒绝", async () => {
    const res = await service.submit("builder", "n1", { ...validInput, durationDays: 999 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("可只填文字，费用与工期留空", async () => {
    const res = await service.submit("builder", "n1", validInput);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const p = ctx.proposals.get(res.value.id)!;
    expect(p.quote).toBeNull();
    expect(p.durationDays).toBeNull();
    expect(p.status).toBe(ProposalStatus.SUBMITTED);
  });

  it("填写预估费用与联系方式后落库", async () => {
    const res = await service.submit("builder", "n1", {
      ...validInput,
      quote: 300_000n,
      durationDays: 14,
      contact: "微信 demo",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const p = ctx.proposals.get(res.value.id)!;
    expect(p.quote).toBe(300_000n);
    expect(p.durationDays).toBe(14);
    expect(p.contact).toBe("微信 demo");
  });

  it("不传附件时落库为空数组", async () => {
    const res = await service.submit("builder", "n1", validInput);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(ctx.proposals.get(res.value.id)!.attachments).toEqual([]);
  });

  it("合法附件落库", async () => {
    const attachments = [
      "/api/files/fcc7b8a6-7340-45a2-a851-71661382d3cc.jpg",
      "/api/files/11111111-2222-3333-4444-555555555555.pdf",
    ];
    const res = await service.submit("builder", "n1", { ...validInput, attachments });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(ctx.proposals.get(res.value.id)!.attachments).toEqual(attachments);
  });

  it("附件超过 9 个被拒绝", async () => {
    const attachments = Array.from(
      { length: 10 },
      (_, i) => `/api/files/0000000${i}-2222-3333-4444-555555555555.png`,
    );
    const res = await service.submit("builder", "n1", { ...validInput, attachments });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("外链附件被拒绝", async () => {
    const res = await service.submit("builder", "n1", {
      ...validInput,
      attachments: ["https://evil.example.com/x.png"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("javascript 协议附件被拒绝（防存储型 XSS）", async () => {
    const res = await service.submit("builder", "n1", {
      ...validInput,
      attachments: ["javascript:alert(1)"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("伪装成站内路径但扩展名不允许的附件被拒绝", async () => {
    const res = await service.submit("builder", "n1", {
      ...validInput,
      attachments: ["/api/files/fcc7b8a6-7340-45a2-a851-71661382d3cc.svg"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("路径穿越附件被拒绝", async () => {
    const res = await service.submit("builder", "n1", {
      ...validInput,
      attachments: ["/api/files/../../../etc/passwd.png"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });
});

describe("ProposalService 选定应征（F13 / F34）", () => {
  let ctx: ReturnType<typeof makeDb>;
  let service: ProposalService;

  beforeEach(async () => {
    ctx = makeDb();
    service = new ProposalService(ctx.db as never);
    ctx.users.set("requester", { id: "requester", roles: [UserRole.REQUESTER] });
    ctx.users.set("other", { id: "other", roles: [UserRole.REQUESTER] });
    ctx.users.set("op", { id: "op", roles: [UserRole.OPERATOR] });
    ctx.users.set("b1", { id: "b1", roles: [UserRole.BUILDER] });
    ctx.users.set("b2", { id: "b2", roles: [UserRole.BUILDER] });
    ctx.needs.set("n1", {
      id: "n1",
      status: NeedStatus.COLLECTING,
      requesterId: "requester",
    });
    await service.submit("b1", "n1", validInput);
    await service.submit("b2", "n1", validInput);
  });

  it("非发起者不能选定", async () => {
    const first = [...ctx.proposals.values()][0]!;
    const res = await service.select("other", "n1", first.id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
  });

  it("发起者选定后需求进入对接中，其余应征标记未选上", async () => {
    const [a, b] = [...ctx.proposals.values()] as [MemProposal, MemProposal];
    const res = await service.select("requester", "n1", a.id);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.status).toBe(NeedStatus.IN_PROGRESS);
    expect(ctx.needs.get("n1")!.status).toBe(NeedStatus.IN_PROGRESS);
    expect(ctx.proposals.get(a.id)!.status).toBe(ProposalStatus.SELECTED);
    expect(ctx.proposals.get(b.id)!.status).toBe(ProposalStatus.REJECTED);
  });

  it("运营方可代为选定", async () => {
    const first = [...ctx.proposals.values()][0]!;
    const res = await service.select("op", "n1", first.id);
    expect(res.ok).toBe(true);
  });

  it("需求已对接后不能再选定", async () => {
    const [a, b] = [...ctx.proposals.values()] as [MemProposal, MemProposal];
    await service.select("requester", "n1", a.id);
    const res = await service.select("requester", "n1", b.id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });

  it("应征不属于该需求时拒绝", async () => {
    ctx.needs.set("n2", { id: "n2", status: NeedStatus.COLLECTING, requesterId: "requester" });
    const res = await service.select("requester", "n2", [...ctx.proposals.values()][0]!.id);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("NOT_FOUND");
  });
});
