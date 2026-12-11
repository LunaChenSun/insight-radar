import { randomUUID } from "node:crypto";
import { clsx, type ClassValue } from "clsx";

export const uid = () => randomUUID();
export const now = () => Date.now();
export const cn = (...inputs: ClassValue[]) => clsx(inputs);

export function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

export function formatTime(timestamp?: number | null, withDate = true) {
  if (!timestamp) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: withDate ? "2-digit" : undefined,
    day: withDate ? "2-digit" : undefined,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(timestamp);
}

export function relativeTime(timestamp?: number | null) {
  if (!timestamp) return "暂无";
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return "刚刚";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return `${Math.floor(diff / 86_400_000)} 天前`;
}

export function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

export function asOfPayload(dataStatus = "healthy") {
  return { asOf: Date.now(), dataStatus };
}
