import { Cron } from "croner";
import { and, eq, isNotNull, lt, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { eventItems, eventMetricsHourly, events, items, realtimeEvents, sources } from "@/lib/db/schema";
import { sourceConfig } from "@/lib/collectors/config";
import { collectSource, refreshAllHeat, refreshEvent, removeEmptyEvents } from "@/lib/pipeline/run";
import { scanAlerts } from "@/lib/alerts/detect";
import { retryFailedWebhooks } from "@/lib/alerts/notify";
import { rebuildStoryClusters } from "@/lib/stories";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

interface SchedulerState {
  started: boolean;
  jobs: Cron[];
  collecting: boolean;
  lastCollectionAt?: number;
  lastAnalysisAt?: number;
  lastError?: string;
}
const globalForJobs = globalThis as unknown as { schedulerState?: SchedulerState };
const state = globalForJobs.schedulerState ?? (globalForJobs.schedulerState = { started: false, jobs: [], collecting: false });

async function runCollections() {
  if (state.collecting || !env.COLLECT_ENABLED || env.DEMO_MODE) return;
  state.collecting = true;
  state.lastError = undefined;
  try {
    const enabled = db.select().from(sources).where(and(eq(sources.enabled, true), ne(sources.type, "official_api"))).all();
    for (const source of enabled) {
      const interval = (sourceConfig(source).intervalMinutes || 10) * 60_000;
      if (source.lastStartedAt && Date.now() - source.lastStartedAt < interval) continue;
      try { await collectSource(source.id, "schedule"); }
      catch (error) { state.lastError = error instanceof Error ? error.message : "采集失败"; logger.warn({ err: error, sourceId: source.id }, "scheduled collection failed"); }
    }
    state.lastCollectionAt = Date.now();
  } finally { state.collecting = false; }
}

async function runAnalysis() {
  try {
    refreshAllHeat();
    // 议题聚合随分析结果刷新；失败只记录，不阻断告警。
    try { rebuildStoryClusters(); }
    catch (error) { logger.warn({ err: error }, "story cluster rebuild failed"); }
    // webhook 重试失败只记录，不阻断后续告警扫描。
    try { await retryFailedWebhooks(); }
    catch (error) { logger.warn({ err: error }, "webhook retry failed"); }
    if (env.ALERT_SCAN_ENABLED && !env.DEMO_MODE) await scanAlerts();
    state.lastAnalysisAt = Date.now();
  } catch (error) { state.lastError = error instanceof Error ? error.message : "分析失败"; logger.error({ err: error }, "scheduled analysis failed"); }
}

export function runMaintenance() {
  const timestamp = Date.now();
  const cutoff = timestamp - env.DATA_RETENTION_DAYS * 24 * 3_600_000;
  const staleCutoff = timestamp - env.MAX_ARTICLE_AGE_DAYS * 24 * 3_600_000;
  const result = db.transaction(() => {
    const removedItems = db.delete(items).where(lt(items.fetchedAt, cutoff)).run().changes;
    const removedMetrics = db.delete(eventMetricsHourly).where(lt(eventMetricsHourly.bucketStart, cutoff)).run().changes;
    // 发布时间过旧的 active 条目标记为 filtered，避免旧发布时间继续污染事件与逐小时统计。
    const filteredStaleItems = db.update(items).set({
      status: "filtered",
      filterReasonJson: JSON.stringify({ reason: "发布时间过旧", maxArticleAgeDays: env.MAX_ARTICLE_AGE_DAYS, threshold: staleCutoff }),
      updatedAt: timestamp,
    }).where(and(eq(items.status, "active"), isNotNull(items.publishedAt), lt(items.publishedAt, staleCutoff))).run().changes;
    // 被过滤条目不再保留事件关联，避免空事件带着旧计数、旧指标继续出现在统计里。
    db.delete(eventItems).where(sql`exists (select 1 from items where items.id = ${eventItems.itemId} and items.status = 'filtered')`).run();
    // 仅刷新仍有关联条目的活跃事件，并在单个事务内批量完成，避免逐事件独立落盘。
    const activeEventRows = db.selectDistinct({ id: eventItems.eventId }).from(eventItems).all();
    for (const row of activeEventRows) refreshEvent(row.id);
    db.update(events).set({ itemCount: 0, sourceCount: 0, platformCount: 0, heatScore: 0 }).where(sql`not exists (select 1 from event_items where event_items.event_id = ${events.id})`).run();
    const removedEvents = removeEmptyEvents();
    db.delete(eventMetricsHourly).where(sql`not exists (select 1 from events where events.id = ${eventMetricsHourly.eventId})`).run();
    const removedRealtime = db.delete(realtimeEvents).where(lt(realtimeEvents.createdAt, timestamp - 24 * 3_600_000)).run().changes;
    return { removedItems, removedMetrics, removedEvents, removedRealtime, filteredStaleItems };
  });
  logger.info(result, "retention maintenance completed");
  return result;
}

export function startScheduler() {
  if (state.started) return;
  state.started = true;
  state.jobs.push(new Cron("*/5 * * * *", { protect: true }, runCollections));
  state.jobs.push(new Cron("*/5 * * * *", { protect: true }, runAnalysis));
  state.jobs.push(new Cron("17 3 * * *", { protect: true }, () => { runMaintenance(); }));
  setTimeout(() => { void runCollections(); void runAnalysis(); }, 1200);
  logger.info("scheduler started");
}

export function getSchedulerStatus() {
  return { started: state.started, collecting: state.collecting, collectEnabled: env.COLLECT_ENABLED && !env.DEMO_MODE, alertScanEnabled: env.ALERT_SCAN_ENABLED && !env.DEMO_MODE, lastCollectionAt: state.lastCollectionAt, lastAnalysisAt: state.lastAnalysisAt, lastError: state.lastError };
}
