import { describe, it, expect, vi, beforeEach } from "vitest";
import { KycStatus, NeedStatus, UserRole } from "@prisma/client";
import { NeedService, NEED_LIMITS } from "@/domain/need/service";

vi.mock("@/domain/shared/audit", () => ({ writeAudit: vi.fn().mockResolvedValue({}) }));

type MemUser = { id: string; roles: UserRole[]; kycStatus: KycStatus };
type MemNeed = Record<string, unknown> & { id: string; status: NeedStatus };

function makeDb() {
  const users = new Map<string, MemUser>();
  const needs = new Map<string, MemNeed>();
  const logs: Array<Record<string, unknown>> = [];
  let nid = 0;

  const db = {
    user: {
      findUnique: async ({ where }: { where: { id?: string } }) =>
        where.id ? (users.get(where.id) ?? null) : null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<MemUser> }) => {
        const u = users.get(where.id);
        if (!u) throw new Error("user not found");
        Object.assign(u, data);
        return u;
      },
    },
    need: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const n: MemNeed = {
          id: `n${++nid}`,
          createdAt: new Date(),
          updatedAt: new Date(),
          ...data,
        } as unknown as MemNeed;
        needs.set(n.id, n);
        return n;
      },
      // 返回副本，模拟真实 Prisma 不共享对象引用
      findUnique: async ({ where }: { where: { id: string } }) => {
        const n = needs.get(where.id);
        return n ? { ...n } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const n = needs.get(where.id);
        if (!n) throw new Error("need not found");
        Object.assign(n, data);
        return n;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; status?: NeedStatus };
        data: Record<string, unknown>;
      }) => {
        const n = needs.get(where.id);
        if (!n) return { count: 0 };
        if (where.status && n.status !== where.status) return { count: 0 };
        Object.assign(n, data);
        return { count: 1 };
      },
      findMany: async () => [...needs.values()],
      count: async () => needs.size,
    },
    needStatusLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const l = { id: `l${logs.length + 1}`, createdAt: new Date(), ...data };
        logs.push(l);
        return l;
      },
    },
    $transaction: async (arg: unknown) =>
      typeof arg === "function"
        ? (arg as (tx: unknown) => Promise<unknown>)(db)
        : Promise.all(arg as Promise<unknown>[]),
  };

  return { db, users, needs, logs };
}

const validInput = {
  title: "自动整理会议通知为日程",
  description:
    "团队每天在微信群里收到十几条会议通知，需要手动逐条复制到日历，经常漏掉或记错时间，希望有工具能自动识别并生成日程。",
  budgetNote: "预算 3000 元左右，可谈",
  deadline: new Date(Date.now() + 7 * 24 * 3600 * 1000),
  commitmentAccepted: true,
};

describe("NeedService 需求发布（F04 / F34）", () => {
  let ctx: ReturnType<typeof makeDb>;
  let service: NeedService;

  beforeEach(() => {
    ctx = makeDb();
    service = new NeedService(ctx.db as never);
    ctx.users.set("u1", { id: "u1", roles: [UserRole.BACKER], kycStatus: KycStatus.VERIFIED });
    ctx.users.set("u2", { id: "u2", roles: [UserRole.BACKER], kycStatus: KycStatus.NONE });
    ctx.users.set("op", { id: "op", roles: [UserRole.OPERATOR], kycStatus: KycStatus.VERIFIED });
  });

  it("未实名用户不能发布", async () => {
    const res = await service.create("u2", validInput);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
    expect(ctx.needs.size).toBe(0);
  });

  it("标题过短被拒绝", async () => {
    const res = await service.create("u1", { ...validInput, title: "做个工具" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("描述少于下限被拒绝", async () => {
    const res = await service.create("u1", { ...validInput, description: "太短了" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("发布未勾选免责承诺被拒绝", async () => {
    const res = await service.create("u1", { ...validInput, commitmentAccepted: false });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("VALIDATION");
      expect(res.error).toContain("承诺");
    }
    expect(ctx.needs.size).toBe(0);
  });

  it("草稿允许暂不勾选承诺", async () => {
    const res = await service.create(
      "u1",
      { ...validInput, commitmentAccepted: false },
      { publish: false },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.status).toBe(NeedStatus.DRAFT);
      expect(res.value.publishedAt).toBeNull();
    }
  });

  it("正常发布进入征集中，并写入承诺留痕与初始日志", async () => {
    const res = await service.create("u1", validInput);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.status).toBe(NeedStatus.COLLECTING);
    expect(res.value.publishedAt).not.toBeNull();

    const need = ctx.needs.get(res.value.id)!;
    expect(need.budgetNote).toBe("预算 3000 元左右，可谈");
    expect(need.commitmentAcceptedAt).toBeInstanceOf(Date);
    expect(need.commitmentVersion).toBeTruthy();
    expect(need.publishedAt).toBeInstanceOf(Date);

    expect(ctx.logs).toHaveLength(1);
    expect(ctx.logs[0]!.toStatus).toBe(NeedStatus.COLLECTING);
    expect(ctx.logs[0]!.reason).toBe("发布需求");
  });

  it("发布后自动授予需求发起者角色（幂等）", async () => {
    await service.create("u1", validInput);
    expect(ctx.users.get("u1")!.roles).toContain(UserRole.REQUESTER);

    await service.create("u1", { ...validInput, title: "第二个需求标题在这里" });
    const roles = ctx.users.get("u1")!.roles;
    expect(roles.filter((r) => r === UserRole.REQUESTER)).toHaveLength(1);
  });

  it("备注超过上限被拒绝", async () => {
    const res = await service.create("u1", {
      ...validInput,
      budgetNote: "备".repeat(NEED_LIMITS.budgetNoteMax + 1),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("截止时间早于当前被拒绝", async () => {
    const res = await service.create("u1", {
      ...validInput,
      deadline: new Date(Date.now() - 1000),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("附件超过 9 个被拒绝", async () => {
    const res = await service.create("u1", {
      ...validInput,
      attachments: Array.from(
        { length: 10 },
        (_, i) => `/api/files/0000000${i}-2222-3333-4444-555555555555.png`,
      ),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("合法站内附件可发布", async () => {
    const attachments = ["/api/files/fcc7b8a6-7340-45a2-a851-71661382d3cc.jpg"];
    const res = await service.create("u1", { ...validInput, attachments });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(ctx.needs.get(res.value.id)!.attachments).toEqual(attachments);
  });

  it("外链附件被拒绝", async () => {
    const res = await service.create("u1", {
      ...validInput,
      attachments: ["https://evil.example.com/x.png"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("javascript 协议附件被拒绝（防存储型 XSS）", async () => {
    const res = await service.create("u1", {
      ...validInput,
      attachments: ["javascript:alert(1)"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });

  it("路径穿越附件被拒绝", async () => {
    const res = await service.create("u1", {
      ...validInput,
      attachments: ["/api/files/../../../etc/passwd.png"],
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("VALIDATION");
  });
});

describe("NeedService 状态流转（F06 / F34）", () => {
  let ctx: ReturnType<typeof makeDb>;
  let service: NeedService;

  beforeEach(async () => {
    ctx = makeDb();
    service = new NeedService(ctx.db as never);
    ctx.users.set("u1", { id: "u1", roles: [UserRole.REQUESTER], kycStatus: KycStatus.VERIFIED });
    ctx.users.set("u2", { id: "u2", roles: [UserRole.REQUESTER], kycStatus: KycStatus.VERIFIED });
    ctx.users.set("op", { id: "op", roles: [UserRole.OPERATOR], kycStatus: KycStatus.VERIFIED });
    const created = await service.create("u1", validInput);
    if (!created.ok) throw new Error("seed need failed");
    ctx.needs.set(created.value.id, {
      ...ctx.needs.get(created.value.id)!,
      requesterId: "u1",
    });
  });

  const needId = () => [...ctx.needs.keys()][0]!;

  it("发起者可关闭征集中需求", async () => {
    const res = await service.transition("u1", needId(), NeedStatus.CLOSED, "不做了");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.status).toBe(NeedStatus.CLOSED);
  });

  it("发起者不能直接把自己的需求改成对接中（必须通过选定应征）", async () => {
    const res = await service.transition("u1", needId(), NeedStatus.IN_PROGRESS);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
  });

  it("发起者不能操作他人需求", async () => {
    const res = await service.transition("u2", needId(), NeedStatus.CLOSED);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("FORBIDDEN");
  });

  it("发起者可在对接中标记完成", async () => {
    ctx.needs.get(needId())!.status = NeedStatus.IN_PROGRESS;
    const res = await service.transition("u1", needId(), NeedStatus.COMPLETED, "已完成");
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.status).toBe(NeedStatus.COMPLETED);
  });

  it("运营方可执行合法流转", async () => {
    const res = await service.transition("op", needId(), NeedStatus.IN_PROGRESS);
    expect(res.ok).toBe(true);
  });

  it("非法流转被拒绝（征集中 → 已完成）", async () => {
    const res = await service.transition("op", needId(), NeedStatus.COMPLETED);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });

  it("终态不可再流转", async () => {
    ctx.needs.get(needId())!.status = NeedStatus.COMPLETED;
    const res = await service.transition("op", needId(), NeedStatus.CLOSED);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });

  it("终态对发起者返回 INVALID_STATE 而不是 FORBIDDEN", async () => {
    // 顺序回归：状态机判断必须先于角色判断，否则「已完成」会被误报成「你没权限」
    ctx.needs.get(needId())!.status = NeedStatus.COMPLETED;
    const res = await service.transition("u1", needId(), NeedStatus.CLOSED);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });

  it("历史状态（PLEDGING）不再允许流转", async () => {
    ctx.needs.get(needId())!.status = NeedStatus.PLEDGING;
    const res = await service.transition("op", needId(), NeedStatus.IN_PROGRESS);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("INVALID_STATE");
  });
});
