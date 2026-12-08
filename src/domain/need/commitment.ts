/**
 * 发布承诺（v0.9 / F34）。
 *
 * 平台定位：只做需求发布与展示，不经手任何款项、不参与交易。
 * 用户发布时必须勾选本承诺，勾选时间与文案版本落库留痕。
 */

export const COMMITMENT_VERSION = "v1-2026-12-08";

export const COMMITMENT_TITLE = "发布前请确认以下承诺";

export const COMMITMENT_ITEMS: readonly string[] = [
  "本平台仅提供需求发布与展示服务，不参与需求方与实现方之间的任何交易。",
  "需求中填写的预算、报酬或备注仅为信息说明，平台不代收、不代付、不托管、不担保。",
  "需求方与实现方之间的沟通、交付、付款、发票与售后，均由双方自行协商并各自承担责任。",
  "因交易产生的纠纷与损失由交易双方自行承担，平台不承担赔偿责任，但会协助核实与处理举报。",
];

/** 用于审计与留痕的完整承诺文本。 */
export const COMMITMENT_TEXT = COMMITMENT_ITEMS.join("\n");
