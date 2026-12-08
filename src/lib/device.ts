/**
 * 匿名设备标识（F22）。
 *
 * 仅用于「同一设备对同一需求只计一票」的前置判断：随机 UUID 存在 localStorage，
 * 不含任何硬件信息，服务端只保存其 SHA-256 前 32 位。用户清缓存或换浏览器即失效，
 * 因此它只提高刷票成本，不作为身份凭证。
 */
const KEY = "cd_device_id";

export function getDeviceId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    let id = window.localStorage.getItem(KEY);
    if (!id) {
      id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? `dev-${crypto.randomUUID()}`
          : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    // 隐私模式禁用 localStorage 时静默降级：服务端仍有一人一票与频率限制
    return null;
  }
}
