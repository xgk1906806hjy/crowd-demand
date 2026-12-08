/**
 * 应用启动钩子：把「生产环境禁用 Mock 外部适配器」的合规红线接线到真实启动流程。
 * 仅在 Node 运行时执行（Edge 运行时没有完整环境变量与适配器依赖）。
 *
 * v0.9：资金链路已下线，不再校验支付适配器；改为校验短信 / 邮件 / 实名三类仍在使用的适配器。
 */
export async function register() {
  // 只跳过 Edge 运行时；standalone 下 NEXT_RUNTIME 可能为空，不能因此静默跳过合规校验
  if (process.env.NEXT_RUNTIME === "edge") return;

  const { env, assertMockAdapterAllowed } = await import("@/lib/env");
  if (env.SMS_ADAPTER === "mock") assertMockAdapterAllowed("短信");
  if (env.EMAIL_ADAPTER === "mock") assertMockAdapterAllowed("邮件");
  if (env.KYC_ADAPTER === "mock") assertMockAdapterAllowed("实名");
}
