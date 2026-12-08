import { prisma } from "@/infrastructure/prisma/client";

export interface ReputationView {
  score: number;
  /** 被需求方选定的应征数（v0.9 口径：不再有项目与放款，以「被选定」为履约信号） */
  completedProjects: number;
  /** 提交过的应征总数 */
  totalProjects: number;
  /** 历史字段：无退款概念，恒为 0 */
  refundedProjects: number;
  /** 历史字段：恒为 0 */
  refundRate: number;
}

const BASE_SCORE = 60;
const SELECTED_BONUS = 8;

/**
 * 基础版信誉分（v0.9）：以「应征被选中」为正向信号。
 *
 * 平台不参与交易，无法核实真实交付结果，因此只把「被需求方选定」作为
 * 轻量信用参考，不构成对交付能力的担保。
 */
export class ReputationService {
  constructor(private readonly db: typeof prisma = prisma) {}

  async compute(userId: string): Promise<ReputationView> {
    const [totalProjects, completedProjects] = await Promise.all([
      this.db.proposal.count({ where: { builderId: userId } }),
      this.db.proposal.count({ where: { builderId: userId, status: "SELECTED" } }),
    ]);

    const raw = BASE_SCORE + completedProjects * SELECTED_BONUS;
    const score = Math.max(0, Math.min(100, raw));

    return {
      score,
      completedProjects,
      totalProjects,
      refundedProjects: 0,
      refundRate: 0,
    };
  }

  /** 计算并写回 User.reputationScore。 */
  async refresh(userId: string): Promise<ReputationView> {
    const view = await this.compute(userId);
    await this.db.user.update({
      where: { id: userId },
      data: { reputationScore: view.score },
    });
    return view;
  }
}
