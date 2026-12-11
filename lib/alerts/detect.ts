import { and, desc, eq, gt, gte, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { alertRules, alerts, eventItems, eventMetricsHourly, events, items, sentimentResults, sources, type AlertRule, type Event } from "@/lib/db/schema";
import { calculateHeat, mad, median } from "@/lib/pipeline/heat";
import { env } from "@/lib/env";
import { now, parseJson, uid } from "@/lib/utils";
import { publishRealtime } from "@/lib/realtime/bus";
import { deliverWebhook } from "./notify";

const HOUR = 3_600_000;

function recentEventItems(eventId: string, since: number) {
  return db.select({ item: items, sentiment: sentimentResults }).from(eventItems)
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(eq(eventItems.eventId, eventId), eq(items.status, "active"), gt(sql<number>`coalesce(${items.publishedAt}, ${items.fetchedAt})`, since))).all();
}

async function createAlert(rule: AlertRule, event: Event, explanation: Record<string, unknown>) {
  const timestamp = now();
  // 滚动 cooldown：同一个规则+事件在冷却窗口内不重复告警。
  const latest = db.select({ triggeredAt: alerts.triggeredAt }).from(alerts)
    .where(and(eq(alerts.ruleId, rule.id), eq(alerts.eventId, event.id)))
    .orderBy(desc(alerts.triggeredAt)).limit(1).get();
  if (latest && timestamp - latest.triggeredAt < rule.cooldownMinutes * 60_000) return null;
  // dedupeKey 按 cooldown 窗口分桶，配合唯一索引做原子去重，取代「先查后插」的竞态窗口。
  const dedupeKey = `${rule.id}:${event.id}:${Math.floor(timestamp / (rule.cooldownMinutes * 60_000))}`;
  const severity = rule.type === "major_negative" ? "critical" : "high";
  const alertId = uid();
  const inserted = db.insert(alerts).values({
    id: alertId, ruleId: rule.id, eventId: event.id, type: rule.type, severity,
    title: `${rule.name}｜${event.title}`, status: "new", triggeredAt: timestamp,
    dedupeKey, explanationJson: JSON.stringify(explanation),
  }).onConflictDoNothing().returning({ id: alerts.id }).get();
  if (!inserted) return null; // 同窗口已存在，原子去重命中
  publishRealtime("alert.created", { alertId, eventId: event.id, type: rule.type, severity, title: event.title });
  // 仅在确实插入成功时投递，避免去重命中仍发通知。
  if (rule.webhookEnabled && env.ALERT_WEBHOOK_URL) {
    try { await deliverWebhook(alertId); } catch { /* 投递失败已记录，可在任务中重试 */ }
  }
  return alertId;
}

async function detectHeat(rule: AlertRule, event: Event) {
  const config = parseJson<Record<string, number>>(rule.configJson, {});
  const currentBucket = Math.floor(now() / HOUR) * HOUR;
  const from = currentBucket - 24 * HOUR;
  // 读取真实的逐小时桶，而不是把 heatExplanationJson.itemCount60m 当作桶增量。
  const rows = db.select().from(eventMetricsHourly)
    .where(and(eq(eventMetricsHourly.eventId, event.id), gte(eventMetricsHourly.bucketStart, from)))
    .orderBy(eventMetricsHourly.bucketStart).all();
  const byBucket = new Map(rows.map((row) => [row.bucketStart, row]));
  const minBaseline = config.minBaseline ?? 12;
  // 仍需足够多的真实历史桶（不含当前小时），避免只有零星数据时误报。
  const observedBaselineRows = rows.filter((row) => row.bucketStart < currentBucket);
  if (observedBaselineRows.length < minBaseline) return null;
  // 近 24 小时逐小时基线，缺失小时补 0，从旧到新排列。
  const baseline: number[] = [];
  for (let hour = 24; hour >= 1; hour--) baseline.push(byBucket.get(currentBucket - hour * HOUR)?.itemCount ?? 0);
  const currentItems = byBucket.get(currentBucket)?.itemCount ?? 0;
  if (currentItems < (config.minItems ?? 5)) return null;
  const center = median(baseline);
  const robustSigma = 1.4826 * mad(baseline);
  const threshold = center + (config.robustSigmaMultiplier ?? 3) * Math.max(1, robustSigma);
  const previousHeat = byBucket.get(currentBucket - HOUR)?.heatScore ?? 0;
  const heatIncrease = event.heatScore - previousHeat;
  if (currentItems <= threshold || heatIncrease < (config.minHeatIncrease ?? 15)) return null;
  return createAlert(rule, event, {
    currentItems, baselineMedian: center, mad: mad(baseline), robustSigma, threshold,
    currentHeat: event.heatScore, previousHeat, heatIncrease, sampleCount: baseline.length,
    message: `当前小时 ${currentItems} 条，近 24 小时基线中位数 ${center} 条，超过稳健阈值 ${threshold.toFixed(1)}；热度增加 ${heatIncrease.toFixed(1)}`,
  });
}

async function detectNegative(rule: AlertRule, event: Event) {
  const config = parseJson<Record<string, number>>(rule.configJson, {});
  const windowHours = Math.max(1, config.windowHours ?? 1);
  const rows = recentEventItems(event.id, now() - windowHours * HOUR);
  if (!rows.length) return null;
  const negative = rows.filter((row) => row.sentiment?.label === "negative");
  const ratio = negative.length / rows.length;
  const sourceCount = new Set(negative.map(({ item }) => item.sourceId)).size;
  const evidenceItems = negative.filter((row) => parseJson<unknown[]>(row.sentiment?.evidenceJson, []).length > 0).length;
  const minItems = config.minNegativeItems ?? 3;
  const minRatio = config.minNegativeRatio ?? 0.6;
  const minSources = config.minSources ?? 2;
  const minHeat = config.minHeat ?? 40;
  const minEvidence = config.minEvidenceItems ?? 2;
  if (negative.length < minItems || ratio < minRatio || sourceCount < minSources || event.heatScore < minHeat || evidenceItems < minEvidence) return null;
  const windowLabel = windowHours === 1 ? "近 60 分钟" : `近 ${windowHours} 小时`;
  return createAlert(rule, event, {
    negativeItems: negative.length, totalItems: rows.length, negativeRatio: ratio,
    sourceCount, heatScore: event.heatScore, evidenceItems,
    thresholds: { minItems, minRatio, minSources, minHeat, minEvidence },
    message: `${windowLabel}负面 ${negative.length}/${rows.length} 条（${(ratio * 100).toFixed(0)}%），涉及 ${sourceCount} 个来源，热度 ${event.heatScore.toFixed(1)}`,
  });
}

export async function scanAlerts() {
  const rules = db.select().from(alertRules).where(eq(alertRules.enabled, true)).all();
  const maxWindowHours = Math.max(24, ...rules.map((rule) => parseJson<Record<string, number>>(rule.configJson, {}).windowHours ?? 24));
  const recentEvents = db.select().from(events).where(gt(events.lastSeenAt, now() - maxWindowHours * HOUR)).all();
  const created: string[] = [];
  for (const rule of rules) {
    for (const event of recentEvents) {
      const id = rule.type === "heat_spike" ? await detectHeat(rule, event) : await detectNegative(rule, event);
      if (id) created.push(id);
    }
  }
  return created;
}

export function heatSnapshot(eventId: string) {
  const rows = recentEventItems(eventId, now() - 24 * HOUR);
  const meta = new Map<string, { publisherGroup?: string; sourceWeight?: number }>();
  for (const source of db.select({ id: sources.id, configJson: sources.configJson }).from(sources).all()) {
    const config = parseJson<Record<string, unknown>>(source.configJson, {});
    meta.set(source.id, {
      publisherGroup: typeof config.publisherGroup === "string" && config.publisherGroup ? config.publisherGroup : undefined,
      sourceWeight: typeof config.sourceWeight === "number" && Number.isFinite(config.sourceWeight) ? config.sourceWeight : undefined,
    });
  }
  return calculateHeat(rows.map(({ item }) => {
    const sourceMeta = meta.get(item.sourceId);
    return {
      sourceId: item.sourceId,
      platform: item.platform,
      publishedAt: item.publishedAt,
      fetchedAt: item.fetchedAt,
      publisherGroup: sourceMeta?.publisherGroup,
      sourceWeight: sourceMeta?.sourceWeight,
    };
  }), now());
}
