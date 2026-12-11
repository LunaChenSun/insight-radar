import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asc, eq } from "drizzle-orm";

const projectRoot = process.cwd();
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "insight-radar-integration-"));
const databaseFile = path.join(tempDir, "integration.db");
const envKeys = [
  "DATABASE_URL",
  "DEMO_MODE",
  "COLLECT_ENABLED",
  "ALERT_SCAN_ENABLED",
  "DATA_RETENTION_DAYS",
  "LOG_LEVEL",
] as const;
const previousEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));

// db/env 模块在 import 时创建 singleton，必须先固定临时数据库和维护窗口。
process.env.DATABASE_URL = `file:${databaseFile}`;
process.env.DEMO_MODE = "false";
process.env.COLLECT_ENABLED = "false";
process.env.ALERT_SCAN_ENABLED = "false";
process.env.DATA_RETENTION_DAYS = "7";
process.env.LOG_LEVEL = "silent";

const { createDatabase, db, runMigrations, sqlite } = await import("@/lib/db/client");
const {
  alertReviews,
  alertRules,
  alerts,
  annotationCases,
  annotationDecisions,
  collectionRuns,
  eventItems,
  eventMetricsHourly,
  events,
  items,
  notificationDeliveries,
  realtimeEvents,
  savedViews,
  sentimentResults,
  sources,
  storyClusterEvents,
  storyClusters,
  topicItems,
  topics,
} = await import("@/lib/db/schema");
const { readSourceConfigs } = await import("@/lib/collectors/config");
const { registerCollector } = await import("@/lib/collectors/registry");
const { collectSource, removeEmptyEvents, rebuildAllEvents } = await import("@/lib/pipeline/run");
const { runMaintenance } = await import("@/lib/jobs/scheduler");
const { getAlertList, getEventList, getItemList, getSourceList, getStats } = await import("@/lib/queries");
const { scanAlerts } = await import("@/lib/alerts/detect");
const { getStoryClusterList, rebuildStoryClusters } = await import("@/lib/stories");
const { generateLabelCases, getLabelCases, getLabelEvaluation, saveLabelDecision } = await import("@/lib/labels");
const { createSavedView, deleteSavedView, listAlertReviews, listSavedViews, saveAlertReview } = await import("@/lib/workflows");

const require = createRequire(import.meta.url);
const tsxCli = require.resolve("tsx/cli");
const DAY = 24 * 60 * 60 * 1000;

function sourceValues(id: string, adapterKey = "integration-fixture") {
  const timestamp = Date.now();
  const config = {
    id,
    name: `集成来源 ${id}`,
    adapter: adapterKey,
    type: "rss",
    url: "https://fixture.test/feed.xml",
    platform: "集成测试",
    region: "unknown",
    enabled: true,
  };
  return {
    id,
    name: config.name,
    adapterKey,
    type: config.type,
    platform: config.platform,
    baseUrl: config.url,
    regionCode: config.region,
    enabled: true,
    configJson: JSON.stringify(config),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function itemValues(id: string, sourceId: string, fetchedAt: number) {
  return {
    id,
    sourceId,
    url: `https://fixture.test/articles/${id}`,
    canonicalUrl: `https://fixture.test/articles/${id}`,
    title: `集成测试条目 ${id}`,
    summary: "用于数据库维护集成测试的正常内容",
    contentText: "这条内容用于验证条目与事件之间的关联以及数据保留策略。",
    publishedAt: fetchedAt,
    fetchedAt,
    updatedAt: fetchedAt,
    platform: "集成测试",
    contentHash: `hash-${id}`,
    simhash64: "0000000000000000",
  };
}

function eventValues(id: string, itemCount: number, timestamp = Date.now()) {
  return {
    id,
    title: `集成测试事件 ${id}`,
    firstSeenAt: timestamp,
    lastSeenAt: timestamp,
    itemCount,
    sourceCount: itemCount > 0 ? 1 : 0,
    platformCount: itemCount > 0 ? 1 : 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function clearDatabase() {
  db.transaction(() => {
    db.delete(notificationDeliveries).run();
    db.delete(annotationDecisions).run();
    db.delete(annotationCases).run();
    db.delete(alertReviews).run();
    db.delete(savedViews).run();
    db.delete(storyClusterEvents).run();
    db.delete(storyClusters).run();
    db.delete(alerts).run();
    db.delete(alertRules).run();
    db.delete(eventMetricsHourly).run();
    db.delete(sentimentResults).run();
    db.delete(topicItems).run();
    db.delete(topics).run();
    db.delete(eventItems).run();
    db.delete(realtimeEvents).run();
    db.delete(events).run();
    db.delete(items).run();
    db.delete(collectionRuns).run();
    db.delete(sources).run();
  });
}

function runBootstrap(databasePath: string) {
  return spawnSync(process.execPath, [tsxCli, "scripts/bootstrap.ts"], {
    cwd: projectRoot,
    env: {
      ...process.env,
      DATABASE_URL: `file:${databasePath}`,
      DEMO_MODE: "false",
      COLLECT_ENABLED: "false",
      ALERT_SCAN_ENABLED: "false",
      DATA_RETENTION_DAYS: "7",
      NODE_ENV: "test",
      LOG_LEVEL: "silent",
    },
    encoding: "utf8",
    timeout: 30_000,
  });
}

beforeAll(() => {
  runMigrations();
});

beforeEach(() => {
  clearDatabase();
});

afterAll(() => {
  sqlite.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
  for (const key of envKeys) {
    const value = previousEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe("SQLite 集成测试", () => {
  it("bootstrap 和迁移在全新临时数据库上重复执行保持幂等", () => {
    const bootstrapFile = path.join(tempDir, "bootstrap.db");
    const configuredSources = readSourceConfigs();
    expect(configuredSources.length).toBeGreaterThan(0);

    const first = runBootstrap(bootstrapFile);
    expect(first.status, first.stderr || first.stdout).toBe(0);
    const second = runBootstrap(bootstrapFile);
    expect(second.status, second.stderr || second.stdout).toBe(0);

    const inspection = createDatabase(bootstrapFile);
    try {
      const sourceRows = inspection.db.select({ id: sources.id }).from(sources).orderBy(asc(sources.id)).all();
      expect(sourceRows.map(({ id }) => id)).toEqual(configuredSources.map(({ id }) => id).sort());
      expect(inspection.db.select().from(alertRules).all()).toHaveLength(2);
      const migration = inspection.sqlite.prepare("SELECT COUNT(*) AS count FROM __drizzle_migrations").get() as { count: number };
      expect(migration.count).toBe(3);
    } finally {
      inspection.sqlite.close();
    }
  }, 60_000);

  it("同一内存 fixture 来源采集两次只插入一次并准确记录计数和状态", async () => {
    const collectedItem = {
      externalId: "article-1",
      url: "https://fixture.test/articles/1?utm_source=integration",
      title: "杭州发布人工智能产业支持政策",
      summary: "杭州支持人工智能企业开展技术创新和产业协作。",
      contentText: "杭州发布人工智能产业支持政策，支持企业建设创新平台，推动技术研发、人才培养和公共服务协同发展。",
      publishedAt: Date.now(),
    };
    const collector = { collect: vi.fn(async () => ({ items: [collectedItem] })) };
    registerCollector("integration-fixture", collector);
    db.insert(sources).values(sourceValues("fixture-source")).run();

    const first = await collectSource("fixture-source", "manual");
    expect(first).toMatchObject({ fetchedCount: 1, insertedCount: 1, duplicateCount: 0, filteredCount: 0, notModified: false });
    const sourceAfterFirst = db.select().from(sources).where(eq(sources.id, "fixture-source")).get();
    expect(sourceAfterFirst).toMatchObject({ status: "healthy", consecutiveFailures: 0 });

    const second = await collectSource("fixture-source", "manual");
    expect(second).toMatchObject({ fetchedCount: 1, insertedCount: 0, duplicateCount: 1, filteredCount: 0, notModified: false });
    expect(collector.collect).toHaveBeenCalledTimes(2);
    expect(db.select().from(items).all()).toHaveLength(1);

    const runs = db.select().from(collectionRuns).orderBy(asc(collectionRuns.startedAt), asc(collectionRuns.id)).all();
    expect(runs).toHaveLength(2);
    expect(runs.map(({ status, fetchedCount, insertedCount, duplicateCount, filteredCount }) => ({
      status,
      fetchedCount,
      insertedCount,
      duplicateCount,
      filteredCount,
    }))).toEqual([
      { status: "success", fetchedCount: 1, insertedCount: 1, duplicateCount: 0, filteredCount: 0 },
      { status: "success", fetchedCount: 1, insertedCount: 0, duplicateCount: 1, filteredCount: 0 },
    ]);

    const source = db.select().from(sources).where(eq(sources.id, "fixture-source")).get();
    expect(source).toMatchObject({ status: "healthy", consecutiveFailures: 0, lastErrorCode: null, lastErrorMessage: null });
    expect(source?.lastStartedAt).toEqual(expect.any(Number));
    expect(source?.lastSuccessAt).toEqual(expect.any(Number));
    expect(source?.lastItemAt).toEqual(expect.any(Number));
    expect(source!.lastStartedAt!).toBeGreaterThanOrEqual(sourceAfterFirst!.lastStartedAt!);
    expect(source!.lastSuccessAt!).toBeGreaterThanOrEqual(sourceAfterFirst!.lastSuccessAt!);
  });

  it("条目处理异常不会被伪装成过滤或成功", async () => {
    registerCollector("broken-fixture", { collect: vi.fn(async () => ({ items: [{
      externalId: "broken-1",
      url: "http://[",
      title: "正常标题但 URL 非法",
      contentText: "这条内容长度足够，但 URL 无法被规范化。",
      publishedAt: Date.now(),
    }] })) });
    db.insert(sources).values(sourceValues("broken-source", "broken-fixture")).run();

    const result = await collectSource("broken-source", "manual");
    expect(result).toMatchObject({ fetchedCount: 1, insertedCount: 0, filteredCount: 0, processingErrors: 1 });
    const run = db.select().from(collectionRuns).where(eq(collectionRuns.sourceId, "broken-source")).get();
    expect(run).toMatchObject({ status: "partial", errorCode: "ITEM_PROCESSING_FAILED" });
    const source = db.select().from(sources).where(eq(sources.id, "broken-source")).get();
    expect(source).toMatchObject({ status: "failed", lastItemAt: null, lastSuccessAt: null });
    expect(source?.lastErrorCode).toBe("ITEM_PROCESSING_FAILED");
  });

  it("重聚类保留历史预警并解除旧事件关联", () => {
    const timestamp = Date.now();
    db.insert(sources).values(sourceValues("recluster-source")).run();
    db.insert(items).values(itemValues("recluster-item", "recluster-source", timestamp)).run();
    db.insert(events).values(eventValues("old-event", 1, timestamp)).run();
    db.insert(eventItems).values({ eventId: "old-event", itemId: "recluster-item", similarity: 1 }).run();
    db.insert(alerts).values({
      id: "historical-alert", ruleId: null, eventId: "old-event", type: "major_negative",
      severity: "critical", title: "历史预警", status: "new", triggeredAt: timestamp,
      dedupeKey: "historical-alert", explanationJson: "{}",
    }).run();
    db.insert(notificationDeliveries).values({
      id: "historical-delivery", alertId: "historical-alert", channel: "webhook",
      status: "delivered", attemptCount: 1, deliveredAt: timestamp, createdAt: timestamp,
    }).run();

    const result = rebuildAllEvents();
    expect(result.processedItems).toBe(1);
    expect(result.eventCount).toBe(1);
    const alert = db.select().from(alerts).where(eq(alerts.id, "historical-alert")).get();
    expect(alert).toMatchObject({ status: "new", eventId: null });
    expect(db.select().from(notificationDeliveries).all()).toHaveLength(1);
  });

  it("事件榜单统计跟随当前平台筛选，而不是沿用全事件汇总", () => {
    const timestamp = Date.now();
    db.insert(sources).values(sourceValues("filter-source")).run();
    db.insert(items).values([
      { ...itemValues("platform-a-item", "filter-source", timestamp), platform: "平台A" },
      { ...itemValues("platform-b-item", "filter-source", timestamp), platform: "平台B" },
    ]).run();
    db.insert(events).values(eventValues("filter-event", 2, timestamp)).run();
    db.insert(eventItems).values([
      { eventId: "filter-event", itemId: "platform-a-item", similarity: 1 },
      { eventId: "filter-event", itemId: "platform-b-item", similarity: 1 },
    ]).run();

    const filtered = getEventList({ platform: "平台A", sort: "heat", limit: 20 });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]).toMatchObject({ itemCount: 1, platformCount: 1, sourceCount: 1, platforms: ["平台A"] });
  });

  it("负面预警使用发布时间窗口，不把刚抓取的旧新闻算作近 60 分钟", async () => {
    const timestamp = Date.now();
    const oldPublishedAt = timestamp - 2 * DAY;
    db.insert(alertRules).values({
      id: "negative-window-rule", name: "重大负面", type: "major_negative", enabled: true,
      configJson: JSON.stringify({ minNegativeItems: 3, minNegativeRatio: 0.6, minSources: 2, minHeat: 40, minEvidenceItems: 2 }),
      cooldownMinutes: 60, webhookEnabled: false, createdAt: timestamp, updatedAt: timestamp,
    }).run();
    for (let index = 1; index <= 3; index++) db.insert(sources).values(sourceValues(`negative-source-${index}`)).run();
    db.insert(items).values([1, 2, 3].map((index) => ({
      ...itemValues(`negative-old-item-${index}`, `negative-source-${index}`, timestamp),
      title: `两天前发布的负面报道 ${index}`,
      publishedAt: oldPublishedAt,
      fetchedAt: timestamp,
    }))).run();
    db.insert(sentimentResults).values([1, 2, 3].map((index) => ({
      itemId: `negative-old-item-${index}`, label: "negative", score: -0.8, confidence: 0.9,
      algorithmVersion: "test", evidenceJson: JSON.stringify([{ term: "事故", contribution: -1 }]),
    }))).run();
    db.insert(events).values({
      ...eventValues("old-news-event", 3, timestamp), heatScore: 60,
    }).run();
    db.insert(eventItems).values([1, 2, 3].map((index) => ({
      eventId: "old-news-event", itemId: `negative-old-item-${index}`, similarity: 1,
    }))).run();

    expect(await scanAlerts()).toEqual([]);
  });

  it("预警冷却按滚动时间计算，跨越固定时间桶也不会重复触发", async () => {
    vi.useFakeTimers();
    try {
      const firstTime = new Date("2026-11-07T10:59:50Z").getTime();
      const secondTime = firstTime + 20_000;
      vi.setSystemTime(secondTime);
      db.insert(alertRules).values({
        id: "cooldown-rule", name: "重大负面", type: "major_negative", enabled: true,
        configJson: JSON.stringify({ minNegativeItems: 3, minNegativeRatio: 0.6, minSources: 2, minHeat: 40, minEvidenceItems: 2 }),
        cooldownMinutes: 60, webhookEnabled: false, createdAt: firstTime, updatedAt: firstTime,
      }).run();
      for (let index = 1; index <= 3; index++) db.insert(sources).values(sourceValues(`cooldown-source-${index}`)).run();
      db.insert(items).values([1, 2, 3].map((index) => ({
        ...itemValues(`cooldown-item-${index}`, `cooldown-source-${index}`, secondTime),
        title: `刚刚发布的负面报道 ${index}`,
      }))).run();
      db.insert(sentimentResults).values([1, 2, 3].map((index) => ({
        itemId: `cooldown-item-${index}`, label: "negative", score: -0.8, confidence: 0.9,
        algorithmVersion: "test", evidenceJson: JSON.stringify([{ term: "事故", contribution: -1 }]),
      }))).run();
      db.insert(events).values({ ...eventValues("cooldown-event", 3, secondTime), heatScore: 60 }).run();
      db.insert(eventItems).values([1, 2, 3].map((index) => ({
        eventId: "cooldown-event", itemId: `cooldown-item-${index}`, similarity: 1,
      }))).run();
      db.insert(alerts).values({
        id: "recent-alert", ruleId: "cooldown-rule", eventId: "cooldown-event", type: "major_negative",
        severity: "critical", title: "20 秒前刚触发的预警", status: "new", triggeredAt: firstTime,
        dedupeKey: "recent-alert", explanationJson: "{}",
      }).run();

      expect(await scanAlerts()).toEqual([]);
      expect(db.select({ id: alerts.id }).from(alerts).all()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("来源响应不暴露原始配置、URL 凭据或查询令牌", () => {
    const source = sourceValues("redaction-source");
    db.insert(sources).values({
      ...source,
      baseUrl: "https://user:password@fixture.test/feed.xml?token=secret-value&lang=zh",
      configJson: JSON.stringify({ ...JSON.parse(source.configJson), apiToken: "top-secret", intervalMinutes: 10 }),
    }).run();

    const result = getSourceList().find(({ id }) => id === "redaction-source");
    expect(result).toBeDefined();
    expect(result).not.toHaveProperty("configJson");
    expect(result?.config).toEqual({ intervalMinutes: 10 });
    expect(result?.baseUrl).not.toContain("password");
    expect(result?.baseUrl).not.toContain("secret-value");
    expect(JSON.stringify(result)).not.toContain("top-secret");
  });

  it("信息明细区分事件情感筛选和单条信息情感筛选", () => {
    const timestamp = Date.now();
    db.insert(sources).values(sourceValues("items-source")).run();
    db.insert(items).values([
      { ...itemValues("positive-info", "items-source", timestamp), title: "正面信息" },
      { ...itemValues("negative-info", "items-source", timestamp), title: "负面信息" },
    ]).run();
    db.insert(sentimentResults).values([
      { itemId: "positive-info", label: "positive", score: 0.8, confidence: 0.9, algorithmVersion: "test", evidenceJson: "[]" },
      { itemId: "negative-info", label: "negative", score: -0.8, confidence: 0.9, algorithmVersion: "test", evidenceJson: "[]" },
    ]).run();
    db.insert(events).values({ ...eventValues("items-event", 2, timestamp), sentimentLabel: "positive", heatScore: 50 }).run();
    db.insert(eventItems).values([
      { eventId: "items-event", itemId: "positive-info", similarity: 1 },
      { eventId: "items-event", itemId: "negative-info", similarity: 0.9 },
    ]).run();

    const negative = getItemList({ sentiment: "positive", itemSentiment: "negative", sort: "latest", limit: 20 });
    expect(negative.total).toBe(1);
    expect(negative.items[0]).toMatchObject({ id: "negative-info", eventId: "items-event", sentimentLabel: "negative" });

    const byEvent = getItemList({ sentiment: "positive", sort: "latest", limit: 20 });
    expect(byEvent.total).toBe(2);
    expect(byEvent.items.map(({ id }) => id).sort()).toEqual(["negative-info", "positive-info"]);
  });

  it("关键词搜索覆盖条目摘要且不会把通配符当作全匹配", () => {
    const timestamp = Date.now();
    db.insert(sources).values(sourceValues("keyword-source")).run();
    db.insert(items).values({
      ...itemValues("summary-keyword-item", "keyword-source", timestamp),
      title: "普通标题",
      summary: "摘要中包含独特标记甲",
      contentText: "正文没有特殊检索词",
    }).run();
    db.insert(events).values(eventValues("keyword-event", 1, timestamp)).run();
    db.insert(eventItems).values({ eventId: "keyword-event", itemId: "summary-keyword-item", similarity: 1 }).run();

    expect(getItemList({ keyword: "独特标记甲", limit: 20 }).total).toBe(1);
    expect(getItemList({ keyword: "%", limit: 20 }).total).toBe(0);
  });

  it("事件列表支持单条信息情感筛选", () => {
    const timestamp = Date.now();
    db.insert(sources).values(sourceValues("sentiment-event-source")).run();
    db.insert(items).values([
      itemValues("sentiment-positive", "sentiment-event-source", timestamp),
      itemValues("sentiment-negative", "sentiment-event-source", timestamp),
    ]).run();
    db.insert(sentimentResults).values([
      { itemId: "sentiment-positive", label: "positive", score: 0.8, confidence: 0.9, algorithmVersion: "test", evidenceJson: "[]" },
      { itemId: "sentiment-negative", label: "negative", score: -0.8, confidence: 0.9, algorithmVersion: "test", evidenceJson: "[]" },
    ]).run();
    db.insert(events).values(eventValues("sentiment-filter-event", 2, timestamp)).run();
    db.insert(eventItems).values([
      { eventId: "sentiment-filter-event", itemId: "sentiment-positive", similarity: 1 },
      { eventId: "sentiment-filter-event", itemId: "sentiment-negative", similarity: 0.9 },
    ]).run();

    const result = getEventList({ itemSentiment: "negative", limit: 20 });
    expect(result.total).toBe(1);
    expect(result.items[0]?.negativeCount).toBe(1);
  });

  it("活跃来源统计按启用、健康且未过期配置计算", () => {
    const timestamp = Date.now();
    db.insert(sources).values([
      { ...sourceValues("healthy-source"), status: "healthy", lastSuccessAt: timestamp },
      { ...sourceValues("disabled-source"), enabled: false, status: "healthy", lastSuccessAt: timestamp },
      { ...sourceValues("stale-source"), status: "healthy", lastSuccessAt: timestamp - 60 * 60_000 },
    ]).run();

    expect(getStats({}).overview.activeSourceCount).toBe(1);
  });

  it("预警列表支持准确总数与游标分页", () => {
    const timestamp = Date.now();
    [1, 2, 3].forEach((index) => db.insert(alerts).values({
      id: `page-alert-${index}`, ruleId: null, eventId: null, type: "heat_spike", severity: "high",
      title: `分页预警 ${index}`, status: "new", triggeredAt: timestamp + index,
      dedupeKey: `page-alert-${index}`, explanationJson: "{}",
    }).run());

    const first = getAlertList({ status: "new", limit: 2, cursor: "0" });
    expect(first).toMatchObject({ total: 3, nextCursor: "2", hasMore: true });
    expect(first.items).toHaveLength(2);
    const second = getAlertList({ status: "new", limit: 2, cursor: "2" });
    expect(second).toMatchObject({ total: 3, nextCursor: null, hasMore: false });
    expect(second.items).toHaveLength(1);
    saveAlertReview("page-alert-1", { verdict: "false_positive" });
    expect(getAlertList({ status: "new", review: "false_positive", limit: 1 })).toMatchObject({
      total: 1, hasMore: false, items: [{ id: "page-alert-1" }],
    });
    expect(getAlertList({ status: "acknowledged", review: "false_positive" }).total).toBe(0);
    expect(getAlertList({ review: "unreviewed" }).total).toBe(2);
  });

  it("议题聚合把共同关键词事件归为同一议题且可重复重建", () => {
    const timestamp = Date.now();
    const keywords = ["进博会", "上海", "合作", "签约"];
    db.insert(sources).values(sourceValues("story-source")).run();
    db.insert(items).values([
      { ...itemValues("story-item-a", "story-source", timestamp), title: "进博会合作签约持续推进", summary: "上海进博会合作签约持续推进" },
      { ...itemValues("story-item-b", "story-source", timestamp), title: "进博会合作签约再传进展", summary: "上海进博会合作签约再传进展" },
    ]).run();
    db.insert(events).values([
      { ...eventValues("story-event-a", 1, timestamp), title: "进博会合作签约持续推进", summary: "上海进博会合作签约持续推进", keywordsJson: JSON.stringify(keywords), heatScore: 30 },
      { ...eventValues("story-event-b", 1, timestamp), title: "进博会合作签约再传进展", summary: "上海进博会合作签约再传进展", keywordsJson: JSON.stringify(keywords), heatScore: 25 },
    ]).run();
    db.insert(eventItems).values([
      { eventId: "story-event-a", itemId: "story-item-a", similarity: 1 },
      { eventId: "story-event-b", itemId: "story-item-b", similarity: 1 },
    ]).run();

    const result = rebuildStoryClusters();
    expect(result.processedEvents).toBe(2);
    expect(result.linkedEventCount).toBe(2);
    expect(result.multiEventClusterCount).toBe(1);
    const first = getStoryClusterList();
    expect(first.items[0]).toMatchObject({ eventCount: 2, itemCount: 2 });
    const firstId = first.items[0]?.id;
    const second = rebuildStoryClusters();
    expect(second.linkedEventCount).toBe(2);
    expect(getStoryClusterList().items[0]?.id).toBe(firstId);
  });

  it("标注候选由真实数据生成且决策可幂等保存", () => {
    const timestamp = Date.now();
    const keywords = ["进博会", "上海", "合作", "签约"];
    db.insert(sources).values(sourceValues("label-source")).run();
    db.insert(items).values([
      { ...itemValues("label-item-a", "label-source", timestamp), title: "进博会合作签约持续推进", summary: "上海进博会合作签约持续推进" },
      { ...itemValues("label-item-b", "label-source", timestamp), title: "进博会合作签约再传进展", summary: "上海进博会合作签约再传进展" },
    ]).run();
    db.insert(events).values([
      { ...eventValues("label-event-a", 1, timestamp), title: "进博会合作签约持续推进", keywordsJson: JSON.stringify(keywords) },
      { ...eventValues("label-event-b", 1, timestamp), title: "进博会合作签约再传进展", keywordsJson: JSON.stringify(keywords) },
    ]).run();
    db.insert(eventItems).values([
      { eventId: "label-event-a", itemId: "label-item-a", similarity: 1 },
      { eventId: "label-event-b", itemId: "label-item-b", similarity: 1 },
    ]).run();

    const generated = generateLabelCases(10);
    expect(generated.generated).toBeGreaterThan(0);
    const cases = getLabelCases({ limit: 100 });
    expect(cases.total).toBeGreaterThan(0);
    const first = cases.items[0];
    const decision = saveLabelDecision(first.id, { label: "same", note: "测试标注" });
    expect(decision?.status).toBe("labeled");
    expect(saveLabelDecision(first.id, { label: "different" })?.status).toBe("labeled");
    expect(getLabelEvaluation().labeledEventPairs).toBe(1);
    expect(generateLabelCases(10).generated).toBe(0);
    expect(getLabelCases().items[0].decision?.note).toBe("测试标注");
    rebuildAllEvents();
    const currentLink = db.select().from(eventItems).where(eq(eventItems.itemId, first.leftId)).get();
    expect(currentLink?.eventId).toBeTruthy();
    expect(getLabelCases().items[0].context.leftEventId).toBe(currentLink!.eventId);
  });

  it("待办队列的第一页发生变化后仍能读到全部后续案例", () => {
    const createdAt = Date.now();
    for (const id of ["a", "b", "c", "d"]) {
      db.insert(annotationCases).values({ id, kind: "event_pair", leftId: id, leftTitle: id, source: "real_items", status: "pending", createdAt }).run();
    }
    const options = { status: "pending", pagination: "keyset" as const, limit: 2 };
    const first = getLabelCases(options);
    expect(first.items.map((entry) => entry.id)).toEqual(["a", "b"]);
    saveLabelDecision("a", { label: "same" });
    const second = getLabelCases({ ...options, cursor: first.nextCursor! });
    expect(second.items.map((entry) => entry.id)).toEqual(["c", "d"]);
    expect(second).toMatchObject({ total: 3, hasMore: false });
  });

  it("保存视图与预警复核支持 upsert 和删除", () => {
    const view = createSavedView({ name: "测试视图", scope: "/", filtersJson: "range=7d" });
    expect(listSavedViews("/").some((item) => item.id === view.id)).toBe(true);
    const updated = createSavedView({ name: "测试视图", scope: "/", filtersJson: "range=30d" });
    expect(updated.id).toBe(view.id);
    expect(updated.filtersJson).toBe("range=30d");
    expect(deleteSavedView(view.id)).toBe(true);

    const review = saveAlertReview("review-alert", { verdict: "confirmed", conclusion: "已核实" });
    expect(review).toMatchObject({ alertId: "review-alert", verdict: "confirmed" });
    const changed = saveAlertReview("review-alert", { verdict: "false_positive", conclusion: "误报" });
    expect(changed.verdict).toBe("false_positive");
    expect(listAlertReviews()).toHaveLength(1);
  });

  it("removeEmptyEvents 只删除 itemCount=0 且没有关联条目的事件", () => {
    const timestamp = Date.now();
    db.insert(sources).values(sourceValues("event-source")).run();
    db.insert(items).values([
      itemValues("linked-zero-item", "event-source", timestamp),
      itemValues("linked-positive-item", "event-source", timestamp),
    ]).run();
    db.insert(events).values([
      eventValues("empty-unlinked", 0, timestamp),
      eventValues("empty-linked", 0, timestamp),
      eventValues("positive-unlinked", 1, timestamp),
      eventValues("positive-linked", 1, timestamp),
    ]).run();
    db.insert(eventItems).values([
      { eventId: "empty-linked", itemId: "linked-zero-item", similarity: 1 },
      { eventId: "positive-linked", itemId: "linked-positive-item", similarity: 1 },
    ]).run();

    expect(removeEmptyEvents()).toBe(1);
    const remaining = db.select({ id: events.id }).from(events).orderBy(asc(events.id)).all();
    expect(remaining.map(({ id }) => id)).toEqual(["empty-linked", "positive-linked", "positive-unlinked"]);
    expect(removeEmptyEvents()).toBe(0);
  });

  it("runMaintenance 清理过期条目、指标和实时事件并保留新数据", () => {
    const timestamp = Date.now();
    const oldTimestamp = timestamp - 8 * DAY;
    const freshTimestamp = timestamp - DAY;
    db.insert(sources).values(sourceValues("maintenance-source")).run();
    db.insert(items).values([
      itemValues("expired-item", "maintenance-source", oldTimestamp),
      itemValues("fresh-item", "maintenance-source", freshTimestamp),
    ]).run();
    db.insert(events).values([
      eventValues("expired-event", 1, oldTimestamp),
      eventValues("fresh-event", 1, freshTimestamp),
    ]).run();
    db.insert(eventItems).values([
      { eventId: "expired-event", itemId: "expired-item", similarity: 1 },
      { eventId: "fresh-event", itemId: "fresh-item", similarity: 1 },
    ]).run();
    db.insert(eventMetricsHourly).values([
      { eventId: "fresh-event", bucketStart: oldTimestamp },
      { eventId: "fresh-event", bucketStart: freshTimestamp },
    ]).run();
    db.insert(realtimeEvents).values([
      { eventType: "expired-realtime", payloadJson: "{}", createdAt: timestamp - 25 * 60 * 60 * 1000 },
      { eventType: "fresh-realtime", payloadJson: "{}", createdAt: timestamp - 60 * 60 * 1000 },
    ]).run();

    db.insert(alerts).values({ id: "recent-alert", eventId: "expired-event", type: "heat_spike", severity: "high",
      title: "待复核预警", status: "new", triggeredAt: timestamp, dedupeKey: "recent-alert" }).run();
    saveAlertReview("recent-alert", { verdict: "need_followup", conclusion: "持续关注" });
    expect(runMaintenance()).toEqual({
      removedItems: 1,
      removedMetrics: 1,
      removedEvents: 1,
      removedRealtime: 1,
      filteredStaleItems: 0,
    });
    expect(db.select({ id: items.id }).from(items).all()).toEqual([{ id: "fresh-item" }]);
    expect(db.select({ id: events.id }).from(events).all()).toEqual([{ id: "fresh-event" }]);
    expect(getAlertList({ review: "need_followup" }).items[0]).toMatchObject({ id: "recent-alert", eventId: null });
    expect(listAlertReviews()[0]).toMatchObject({ alertId: "recent-alert", conclusion: "持续关注" });
    const metricBuckets = db.select({ bucketStart: eventMetricsHourly.bucketStart }).from(eventMetricsHourly).all();
    expect(metricBuckets).toContainEqual({ bucketStart: freshTimestamp });
    expect(metricBuckets.length).toBe(2);
    const realtimeTypes = db.select({ eventType: realtimeEvents.eventType }).from(realtimeEvents).all().map(({ eventType }) => eventType);
    expect(realtimeTypes).toContain("fresh-realtime");
    expect(realtimeTypes).not.toContain("expired-realtime");
    expect(realtimeTypes).toContain("event.updated");
    expect(db.select().from(events).where(eq(events.id, "fresh-event")).get()).toMatchObject({
      itemCount: 1,
      sourceCount: 1,
      platformCount: 1,
    });
    expect(db.select({ itemId: eventItems.itemId }).from(eventItems).all()).toEqual([{ itemId: "fresh-item" }]);
  });
});
