import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const booleanEnv = (defaultValue: boolean) => z.preprocess((value) => {
  if (value === undefined || value === "") return defaultValue;
  if (value === true || value === "true" || value === "1" || value === 1) return true;
  if (value === false || value === "false" || value === "0" || value === 0) return false;
  return value;
}, z.boolean());

const envSchema = z.object({
  DATABASE_URL: z.string().default("file:./data/opinion.db"),
  APP_TIMEZONE: z.string().default("Asia/Shanghai"),
  COLLECT_ENABLED: booleanEnv(true),
  ALERT_SCAN_ENABLED: booleanEnv(true),
  ADMIN_TOKEN: z.string().optional(),
  ALERT_WEBHOOK_URL: z.string().url().optional().or(z.literal("")),
  ALERT_WEBHOOK_SECRET: z.string().optional(),
  LLM_ENABLED: booleanEnv(false),
  DEMO_MODE: booleanEnv(false),
  DATA_RETENTION_DAYS: z.coerce.number().int().min(7).max(3650).default(90),
  MAX_ARTICLE_AGE_DAYS: z.coerce.number().int().min(1).max(3650).default(30),
  PUBLIC_ACCESS: booleanEnv(false),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
});

export const env = envSchema.parse({
  DATABASE_URL: process.env.DATABASE_URL,
  APP_TIMEZONE: process.env.APP_TIMEZONE,
  COLLECT_ENABLED: process.env.COLLECT_ENABLED,
  ALERT_SCAN_ENABLED: process.env.ALERT_SCAN_ENABLED,
  ADMIN_TOKEN: process.env.ADMIN_TOKEN,
  ALERT_WEBHOOK_URL: process.env.ALERT_WEBHOOK_URL,
  ALERT_WEBHOOK_SECRET: process.env.ALERT_WEBHOOK_SECRET,
  LLM_ENABLED: process.env.LLM_ENABLED,
  DEMO_MODE: process.env.DEMO_MODE,
  DATA_RETENTION_DAYS: process.env.DATA_RETENTION_DAYS,
  MAX_ARTICLE_AGE_DAYS: process.env.MAX_ARTICLE_AGE_DAYS,
  PUBLIC_ACCESS: process.env.PUBLIC_ACCESS,
  NODE_ENV: process.env.NODE_ENV,
});

export const databasePath = env.DATABASE_URL.replace(/^file:/, "");
export const isDemo = env.DEMO_MODE;

export function assertWriteAllowed(token?: string | null) {
  // 未配置 ADMIN_TOKEN 时保持本地模式放行。
  if (!env.ADMIN_TOKEN) return;
  // 先做等长摘要再比较：既避免 timingSafeEqual 因长度不等直接抛错，又保持常量时间、不泄漏长度信息。
  const expected = createHash("sha256").update(env.ADMIN_TOKEN).digest();
  const actual = createHash("sha256").update(token ?? "").digest();
  if (!timingSafeEqual(expected, actual)) throw new Error("UNAUTHORIZED");
}

// 公开部署（生产 + PUBLIC_ACCESS）若未配置管理令牌，所有写接口将处于无鉴权状态，直接拒绝启动。
if (env.NODE_ENV === "production" && env.PUBLIC_ACCESS && !env.ADMIN_TOKEN) {
  throw new Error("PUBLIC_ACCESS=true 且 NODE_ENV=production 时必须配置 ADMIN_TOKEN");
}
