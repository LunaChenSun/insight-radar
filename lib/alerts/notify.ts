import { createHmac } from "node:crypto";
import { and, eq, inArray, lt } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { alerts, notificationDeliveries } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { now, uid } from "@/lib/utils";
import { logger } from "@/lib/logger";

const MAX_ATTEMPTS = 5;
const MINUTE = 60_000;

type AlertRow = typeof alerts.$inferSelect;

interface DeliveryOutcome {
  ok: boolean;
  statusCode?: number;
  responseSnippet?: string;
  errorMessage?: string;
}

// notification_deliveries 表当前仅提供 lastError 一列，未新增任何字段：
// 把 statusCode / responseSnippet / errorMessage 以 JSON 编码进 lastError，便于重试与排查。
function encodeOutcome(outcome: DeliveryOutcome) {
  return JSON.stringify({
    ...(outcome.statusCode !== undefined ? { statusCode: outcome.statusCode } : {}),
    ...(outcome.responseSnippet ? { responseSnippet: outcome.responseSnippet } : {}),
    ...(outcome.errorMessage ? { errorMessage: outcome.errorMessage } : {}),
  });
}

function buildPayload(alert: AlertRow, isTest: boolean) {
  return JSON.stringify({ type: isTest ? "insight_radar.test" : "insight_radar.alert", alert, sentAt: new Date().toISOString() });
}

async function postWebhook(alert: AlertRow, isTest: boolean): Promise<DeliveryOutcome> {
  if (!env.ALERT_WEBHOOK_URL) return { ok: false, errorMessage: "未配置 ALERT_WEBHOOK_URL" };
  try {
    const body = buildPayload(alert, isTest);
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (env.ALERT_WEBHOOK_SECRET) {
      const signature = createHmac("sha256", env.ALERT_WEBHOOK_SECRET).update(body).digest("hex");
      headers["x-insight-radar-signature"] = `sha256=${signature}`;
    }
    const response = await fetch(env.ALERT_WEBHOOK_URL, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(10_000),
    });
    const responseSnippet = (await response.text().catch(() => "")).slice(0, 500);
    if (!response.ok) return { ok: false, statusCode: response.status, responseSnippet, errorMessage: `Webhook HTTP ${response.status}` };
    return { ok: true, statusCode: response.status, responseSnippet };
  } catch (error) {
    return { ok: false, errorMessage: error instanceof Error ? error.message : "通知投递失败" };
  }
}

function applyOutcome(deliveryId: string, outcome: DeliveryOutcome, attemptCount: number) {
  db.update(notificationDeliveries).set({
    status: outcome.ok ? "delivered" : "failed",
    attemptCount,
    deliveredAt: outcome.ok ? now() : null,
    lastError: encodeOutcome(outcome),
  }).where(eq(notificationDeliveries.id, deliveryId)).run();
}

/** 保持原有签名：先写 pending delivery，再 fetch；成功置 delivered，失败置 failed 并抛出。 */
export async function deliverWebhook(alertId: string, isTest = false) {
  const alert = db.select().from(alerts).where(eq(alerts.id, alertId)).get();
  if (!alert) throw new Error("预警不存在");
  const deliveryId = uid();
  db.insert(notificationDeliveries).values({ id: deliveryId, alertId, channel: "webhook", status: "pending", attemptCount: 1, createdAt: now() }).run();
  const outcome = await postWebhook(alert, isTest);
  applyOutcome(deliveryId, outcome, 1);
  if (!outcome.ok) throw new Error(outcome.errorMessage || "通知投递失败");
  return { delivered: true };
}

/**
 * 重试 failed/pending 且未超过尝试上限的投递，按 attemptCount 做指数退避
 * （累计等待 1/2/4/8/16 分钟，基于首次 createdAt 与已尝试次数），关联 alert 后重新投递。
 * 单条失败只记录结果、不抛出，避免影响整体任务。
 */
export async function retryFailedWebhooks() {
  const candidates = db.select().from(notificationDeliveries).where(and(
    inArray(notificationDeliveries.status, ["failed", "pending"]),
    lt(notificationDeliveries.attemptCount, MAX_ATTEMPTS),
  )).all();
  let retried = 0;
  let delivered = 0;
  let failed = 0;
  for (const delivery of candidates) {
    const backoffMs = (2 ** delivery.attemptCount - 1) * MINUTE;
    if (now() - delivery.createdAt < backoffMs) continue;
    const alert = db.select().from(alerts).where(eq(alerts.id, delivery.alertId)).get();
    if (!alert) continue;
    const attemptCount = delivery.attemptCount + 1;
    let outcome: DeliveryOutcome;
    try { outcome = await postWebhook(alert, false); }
    catch (error) { outcome = { ok: false, errorMessage: error instanceof Error ? error.message : "通知投递失败" }; }
    applyOutcome(delivery.id, outcome, attemptCount);
    retried += 1;
    if (outcome.ok) delivered += 1;
    else failed += 1;
  }
  if (retried) logger.info({ retried, delivered, failed }, "webhook retry completed");
  return { scanned: candidates.length, retried, delivered, failed };
}
