import { createHash } from "node:crypto";

/**
 * 反刷票前置校验（F22）。
 *
 * 定位：P0 阶段已有「登录 + (needId,userId) 唯一约束」两道闸，本模块补三道人机与
 * 频率约束，纯函数便于单测与调参，不依赖数据库：
 *
 * 1. 新账号冷却：注册不足 10 分钟不得投票（批量注册号最常见特征）；
 * 2. 单账号频率：1 小时内最多投 20 票，挡住脚本遍历需求；
 * 3. 同设备去重：同一设备对同一需求只计一票（设备指纹仅存哈希）。
 *
 * 设备指纹由前端 `x-device-id` 传入，服务端哈希后落库；不采集硬件信息、不留原始值。
 */
export const VOTE_GUARD = {
  /** 新账号冷却期（毫秒） */
  minAccountAgeMs: 10 * 60 * 1000,
  /** 单账号每小时最多投票数 */
  maxVotesPerHour: 20,
  /** 同一设备对同一需求最多票数 */
  deviceVotesPerNeed: 1,
} as const;

export type VoteGuardCode = "ACCOUNT_TOO_NEW" | "RATE_LIMITED" | "DEVICE_DUPLICATE";

export interface VoteGuardInput {
  /** 账号注册时间；缺失视为历史账号（不做冷却限制） */
  accountCreatedAt?: Date | null;
  /** 该账号最近 1 小时已投票数 */
  votesLastHour?: number;
  /** 该设备是否已对本需求投过票 */
  sameDeviceVoted?: boolean;
  /** 冷却期覆盖值（毫秒），用于按环境调整；不传则用 VOTE_GUARD.minAccountAgeMs */
  minAccountAgeMs?: number;
  now?: Date;
}

export type VoteGuardResult =
  | { allow: true }
  | { allow: false; code: VoteGuardCode; message: string };

export function evaluateVoteGuard(input: VoteGuardInput): VoteGuardResult {
  const now = input.now ?? new Date();
  const minAge = input.minAccountAgeMs ?? VOTE_GUARD.minAccountAgeMs;

  if (input.accountCreatedAt && minAge > 0) {
    const age = now.getTime() - input.accountCreatedAt.getTime();
    if (age < minAge) {
      const waitMin = Math.ceil((minAge - age) / 60_000);
      return {
        allow: false,
        code: "ACCOUNT_TOO_NEW",
        message: `账号注册时间过短，请 ${waitMin} 分钟后再投票`,
      };
    }
  }

  if ((input.votesLastHour ?? 0) >= VOTE_GUARD.maxVotesPerHour) {
    return {
      allow: false,
      code: "RATE_LIMITED",
      message: `1 小时内最多投 ${VOTE_GUARD.maxVotesPerHour} 票，请稍后再试`,
    };
  }

  if (input.sameDeviceVoted) {
    return {
      allow: false,
      code: "DEVICE_DUPLICATE",
      message: "该设备已对这个需求投过票，同一设备只计一票",
    };
  }

  return { allow: true };
}

/** 设备标识哈希：只存前 32 位十六进制，不可逆、不可用于跨站追踪。 */
export function hashDevice(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (value.length < 8 || value.length > 200) return null;
  return createHash("sha256").update(value).digest("hex").slice(0, 32);
}
