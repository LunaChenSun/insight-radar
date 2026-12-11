import { and, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { alerts, alertReviews, alertRules, collectionRuns, eventItems, eventMetricsHourly, events, items, sentimentResults, sources, topics } from "@/lib/db/schema";
import { env, isDemo } from "@/lib/env";
import { parseJson } from "@/lib/utils";
import { CHINA_REGIONS } from "@/lib/pipeline/normalize";
import { DEFAULT_STOPWORDS } from "@/lib/pipeline/tokenize";
import type { DataStatus, EventListItem, FilterParams, ItemListData, ItemListItem, SentimentLabel } from "@/lib/types";
import type { EventDetail } from "@/lib/client/types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const eventTime = sql<number>`coalesce(${items.publishedAt}, ${items.fetchedAt})`;
const regionNames = new Map([
  ...CHINA_REGIONS.map((region) => [region.code, region.name] as const),
  ["900000", "国际/海外"] as const,
]);

const numericParam = (schema: z.ZodNumber) => z.preprocess(
  (value) => value === "" || value === null || value === undefined ? undefined : Number(value),
  schema.optional(),
);
const filterSchema = z.object({
  from: numericParam(z.number().int().nonnegative()),
  to: numericParam(z.number().int().nonnegative()),
  platform: z.string().trim().max(100).optional(), sourceId: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(), topicId: z.string().trim().max(100).optional(),
  keyword: z.string().trim().max(100).optional(), sentiment: z.enum(["positive", "neutral", "negative"]).optional(),
  itemSentiment: z.enum(["positive", "neutral", "negative"]).optional(),
  minHeat: numericParam(z.number().min(0).max(100)), maxHeat: numericParam(z.number().min(0).max(100)),
  sort: z.enum(["heat", "latest", "published"]).default("heat"),
  cursor: z.string().regex(/^\d+$/).optional(), limit: numericParam(z.number().int().min(1).max(100)).default(20),
}).refine((value) => value.from === undefined || value.to === undefined || value.from <= value.to, { message: "开始时间不能晚于结束时间" })
  .refine((value) => value.minHeat === undefined || value.maxHeat === undefined || value.minHeat <= value.maxHeat, { message: "最低热度不能高于最高热度" });

export function filtersFromUrl(url: string): FilterParams {
  const query = new URL(url).searchParams;
  const raw = Object.fromEntries([...query.entries()].filter(([, value]) => value !== ""));
  return filterSchema.parse(raw);
}

function filterConditions(filters: FilterParams, includeEventFilters = true) {
  const conditions: SQL[] = [eq(items.status, "active")];
  if (filters.from !== undefined) conditions.push(gte(eventTime, filters.from));
  if (filters.to !== undefined) conditions.push(lte(eventTime, filters.to));
  if (filters.platform) conditions.push(eq(items.platform, filters.platform));
  if (filters.sourceId) conditions.push(eq(items.sourceId, filters.sourceId));
  if (filters.region) conditions.push(eq(items.regionCode, filters.region));
  if (filters.topicId) conditions.push(sql`exists (select 1 from topic_items where topic_items.item_id = ${items.id} and topic_items.topic_id = ${filters.topicId})`);
  // itemSentiment 是「条目级」情感：用 exists 子查询匹配条目自身的 sentiment_results.label，
  // 与事件级 sentiment 相互独立，/events 与 /items 都会应用该条件（不再被 /events 忽略）。
  if (filters.itemSentiment) {
    conditions.push(sql`exists (select 1 from sentiment_results where sentiment_results.item_id = ${items.id} and sentiment_results.label = ${filters.itemSentiment})`);
  }
  if (includeEventFilters) {
    // sentiment 是「事件级」情感标签，直接作用在 events.sentiment_label 上（区别于条目级 itemSentiment）。
    if (filters.sentiment) conditions.push(eq(events.sentimentLabel, filters.sentiment));
    if (filters.minHeat !== undefined) conditions.push(gte(events.heatScore, filters.minHeat));
    if (filters.maxHeat !== undefined) conditions.push(lte(events.heatScore, filters.maxHeat));
    // 关键词用 instr + lower 做子串匹配，% 与 _ 不再具备 LIKE 通配语义，避免通配注入。
    if (filters.keyword) {
      conditions.push(sql`instr(lower(coalesce(${events.title}, '') || ' ' || coalesce(${events.summary}, '') || ' ' || coalesce(${events.keywordsJson}, '') || ' ' || coalesce(${items.title}, '') || ' ' || coalesce(${items.summary}, '') || ' ' || coalesce(${items.contentText}, '')), lower(${filters.keyword})) > 0`);
    }
  }
  return conditions;
}

function queryRows(filters: FilterParams) {
  return db.select({
    event: { id: events.id },
    item: { id: items.id, platform: items.platform, publishedAt: items.publishedAt, fetchedAt: items.fetchedAt },
    sentiment: { label: sentimentResults.label },
    source: { id: sources.id, name: sources.name, platform: sources.platform },
  })
    .from(events).innerJoin(eventItems, eq(eventItems.eventId, events.id))
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(...filterConditions(filters))).all();
}

function toEventList(event: typeof events.$inferSelect, rows: Array<{ item: typeof items.$inferSelect; sentiment: typeof sentimentResults.$inferSelect | null }>): EventListItem {
  const timestamps = rows.map(({ item }) => item.publishedAt ?? item.fetchedAt);
  const latest = Math.max(...timestamps);
  const counts = { positive: 0, neutral: 0, negative: 0 };
  let sentimentTotal = 0;
  for (const row of rows) {
    const label = (row.sentiment?.label || "neutral") as keyof typeof counts;
    counts[label]++;
    sentimentTotal += row.sentiment?.score || 0;
  }
  return {
    id: event.id, title: event.title, summary: event.summary,
    keywords: parseJson<string[]>(event.keywordsJson, []).filter((kw) => !DEFAULT_STOPWORDS.has(kw)),
    firstSeenAt: Math.min(...timestamps), lastSeenAt: latest, itemCount: rows.length,
    sourceCount: new Set(rows.map(({ item }) => item.sourceId)).size,
    platformCount: new Set(rows.map(({ item }) => item.platform)).size,
    heatScore: event.heatScore,
    sentimentLabel: event.sentimentLabel as SentimentLabel, sentimentScore: sentimentTotal / rows.length,
    positiveCount: counts.positive, neutralCount: counts.neutral, negativeCount: counts.negative,
    platforms: [...new Set(rows.map(({ item }) => item.platform))],
    regions: [...new Set(rows.map(({ item }) => item.regionCode))],
    status: Date.now() - latest > 6 * HOUR ? "stale" : "active",
  };
}

export function getEventList(filters: FilterParams) {
  // 两段式：先在 events 粒度用 SQL 筛选、排序、分页拿到本页 eventId，再只对这些 eventId 拉明细聚合，
  // 避免全表 .all() 后在 JS 里 slice。
  const conditions = filterConditions(filters);
  const where = and(...conditions);
  const offset = Math.max(0, Number(filters.cursor ?? 0) || 0);
  const limit = filters.limit ?? 20;
  const latest = sql<number>`max(${eventTime})`;
  const earliest = sql<number>`min(${eventTime})`;
  const orderBy = filters.sort === "latest" ? [desc(latest)]
    : filters.sort === "published" ? [desc(earliest)]
      : [desc(events.heatScore), desc(latest)];

  // 只用命中筛选的条目计算首发与更新时间，稳定分页后再读取明细。
  const pageRows = db.select({ id: events.id }).from(events)
    .innerJoin(eventItems, eq(eventItems.eventId, events.id))
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(where).groupBy(events.id).orderBy(...orderBy, events.id).limit(limit).offset(offset).all();
  const pageIds = pageRows.map((row) => row.id);

  const total = db.select({ count: sql<number>`count(distinct ${events.id})` }).from(events)
    .innerJoin(eventItems, eq(eventItems.eventId, events.id))
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(where).get()?.count || 0;
  const nextCursor = offset + limit < total ? String(offset + limit) : null;
  if (!pageIds.length) return { items: [] as EventListItem[], total, nextCursor, dataStatus: getDataStatus() };

  // 第二段：只对本页 eventId 拉取满足同一筛选条件的明细行，再按事件分组聚合。
  const detailRows = db.select({ event: events, item: items, sentiment: sentimentResults, source: sources })
    .from(events)
    .innerJoin(eventItems, eq(eventItems.eventId, events.id))
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(inArray(events.id, pageIds), ...conditions)).all();
  const grouped = new Map<string, { event: typeof events.$inferSelect; rows: Array<{ item: typeof items.$inferSelect; sentiment: typeof sentimentResults.$inferSelect | null }> }>();
  for (const row of detailRows) {
    const group = grouped.get(row.event.id) || { event: row.event, rows: [] };
    group.rows.push({ item: row.item, sentiment: row.sentiment });
    grouped.set(row.event.id, group);
  }
  // 保持第一段 SQL 的分页顺序。
  const itemsPage = pageIds.flatMap((id) => {
    const group = grouped.get(id);
    return group ? [toEventList(group.event, group.rows)] : [];
  });
  return { items: itemsPage, total, nextCursor, dataStatus: getDataStatus() };
}

export function getItemList(filters: FilterParams): ItemListData {
  const conditions = filterConditions(filters); // itemSentiment 已由 filterConditions 统一处理
  const offset = Math.max(0, Number(filters.cursor ?? 0) || 0);
  const limit = filters.limit ?? 20; // 默认与 filterSchema 的 limit 默认值保持一致
  const rows = db.select({ item: items, source: sources, sentiment: sentimentResults, event: events })
    .from(items)
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .innerJoin(eventItems, eq(eventItems.itemId, items.id))
    .innerJoin(events, eq(eventItems.eventId, events.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(...conditions))
    .orderBy(filters.sort === "published" ? desc(eventTime) : desc(items.fetchedAt))
    .limit(limit).offset(offset).all();
  const total = db.select({ count: sql<number>`count(*)` })
    .from(items)
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .innerJoin(eventItems, eq(eventItems.itemId, items.id))
    .innerJoin(events, eq(eventItems.eventId, events.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(...conditions)).get()?.count || 0;
  const list: ItemListItem[] = rows.map(({ item, source, sentiment, event }) => ({
    id: item.id, title: item.title, summary: item.summary, url: publicUrl(item.url), canonicalUrl: publicUrl(item.canonicalUrl),
    sourceId: item.sourceId, sourceName: source.name, eventId: event.id, eventTitle: event.title,
    platform: item.platform, regionCode: item.regionCode, regionName: regionNames.get(item.regionCode) || (item.regionCode === "unknown" ? "未识别" : item.regionCode), publishedAt: item.publishedAt, fetchedAt: item.fetchedAt,
    sentimentLabel: (sentiment?.label || "neutral") as SentimentLabel, sentimentScore: sentiment?.score || 0,
  }));
  const hasMore = offset + limit < total;
  return { items: list, total, nextCursor: hasMore ? String(offset + limit) : null, hasMore, dataStatus: getDataStatus() };
}

export function getEventDetail(eventId: string): EventDetail | null {
  const event = db.select().from(events).where(eq(events.id, eventId)).get();
  if (!event) return null;
  const rows = db.select({ item: items, sentiment: sentimentResults, source: sources, link: eventItems })
    .from(eventItems).innerJoin(items, eq(eventItems.itemId, items.id))
    .innerJoin(sources, eq(items.sourceId, sources.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(eq(eventItems.eventId, eventId), eq(items.status, "active")))
    .orderBy(desc(items.publishedAt), desc(items.fetchedAt)).all();
  const trend = db.select().from(eventMetricsHourly).where(eq(eventMetricsHourly.eventId, eventId)).orderBy(eventMetricsHourly.bucketStart).limit(24 * 90).all();
  const sourceMap = new Map<string, { name: string; platform: string; count: number }>();
  for (const { source } of rows) {
    const value = sourceMap.get(source.id) || { name: source.name, platform: source.platform, count: 0 };
    value.count++;
    sourceMap.set(source.id, value);
  }
  // 白名单 DTO：不再展开 ...event / ...item，隐藏 keywordsJson、heatExplanationJson、
  // sourceMetadataJson、contentHash、simhash64、filterReasonJson、duplicateOfId、isDemo 等内部字段。
  return {
    id: event.id, title: event.title, summary: event.summary,
    keywords: parseJson<string[]>(event.keywordsJson, []).filter((kw) => !DEFAULT_STOPWORDS.has(kw)),
    firstSeenAt: event.firstSeenAt, lastSeenAt: event.lastSeenAt,
    itemCount: event.itemCount, sourceCount: event.sourceCount, platformCount: event.platformCount,
    heatScore: event.heatScore,
    sentimentLabel: event.sentimentLabel as SentimentLabel, sentimentScore: event.sentimentScore,
    positiveCount: event.positiveCount, neutralCount: event.neutralCount, negativeCount: event.negativeCount,
    representativeItemId: event.representativeItemId, clusterVersion: event.clusterVersion,
    createdAt: event.createdAt, updatedAt: event.updatedAt,
    heatExplanation: parseJson(event.heatExplanationJson, {}),
    items: rows.map(({ item, sentiment, source, link }) => ({
      id: item.id, sourceId: item.sourceId, sourceName: source.name,
      url: publicUrl(item.url), canonicalUrl: publicUrl(item.canonicalUrl),
      title: item.title, summary: item.summary, contentText: item.contentText, author: item.author,
      publishedAt: item.publishedAt, fetchedAt: item.fetchedAt,
      platform: item.platform, regionCode: item.regionCode,
      sentiment: sentiment ? {
        itemId: sentiment.itemId, label: sentiment.label as SentimentLabel,
        score: sentiment.score, confidence: sentiment.confidence, algorithmVersion: sentiment.algorithmVersion,
      } : null,
      sentimentEvidence: parseJson(sentiment?.evidenceJson, []),
      clusterExplanation: parseJson(link.clusterExplanationJson, {}),
    })),
    trend: trend.map((point) => ({
      time: point.bucketStart, bucketStart: point.bucketStart,
      itemCount: point.itemCount, sourceCount: point.sourceCount,
      positiveCount: point.positiveCount, neutralCount: point.neutralCount, negativeCount: point.negativeCount,
      heatScore: point.heatScore, dataComplete: point.dataComplete,
    })),
    sourceDistribution: [...sourceMap.values()].sort((a, b) => b.count - a.count),
    dataStatus: getDataStatus(),
  };
}

function startOfDayInTimezone(timestamp: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const wholeSecond = Math.floor(timestamp / 1000) * 1000;
  const localAsUtc = Date.UTC(Number(value.year), Number(value.month) - 1, Number(value.day), Number(value.hour), Number(value.minute), Number(value.second));
  const offset = localAsUtc - wholeSecond;
  return Date.UTC(Number(value.year), Number(value.month) - 1, Number(value.day)) - offset;
}

export function getStats(filters: FilterParams) {
  const rows = queryRows({ ...filters, limit: 100 });
  const eventIds = new Set(rows.map((row) => row.event.id));
  const sentiments = { positive: 0, neutral: 0, negative: 0 };
  const platformMap = new Map<string, number>();
  const sourceMap = new Map<string, { name: string; platform: string; count: number }>();
  const bucketSize = filters.from !== undefined && filters.to !== undefined && filters.to - filters.from > 7 * DAY ? DAY : HOUR;
  const trendMap = new Map<number, { time: number; total: number; positive: number; neutral: number; negative: number }>();
  for (const row of rows) {
    const label = (row.sentiment?.label || "neutral") as keyof typeof sentiments;
    sentiments[label]++;
    platformMap.set(row.item.platform, (platformMap.get(row.item.platform) || 0) + 1);
    const source = sourceMap.get(row.source.id) || { name: row.source.name, platform: row.source.platform, count: 0 };
    source.count++;
    sourceMap.set(row.source.id, source);
    const timestamp = row.item.publishedAt ?? row.item.fetchedAt;
    const bucket = bucketSize === DAY ? startOfDayInTimezone(timestamp, env.APP_TIMEZONE) : Math.floor(timestamp / bucketSize) * bucketSize;
    const point = trendMap.get(bucket) || { time: bucket, total: 0, positive: 0, neutral: 0, negative: 0 };
    point.total++;
    point[label]++;
    trendMap.set(bucket, point);
  }
  return {
    overview: {
      eventCount: eventIds.size, itemCount: rows.length,
      negativeRatio: rows.length ? sentiments.negative / rows.length : 0,
      // activeSourceCount 是「配置健康来源数」：启用 + 非 official_api + healthy + 最近成功未过期，
      // 与 /meta/filters 前端口径一致；filteredSourceCount 是「当前筛选行涉及的独立来源数」，两者不可混用。
      activeSourceCount: db.select().from(sources).all().filter((source) => source.enabled
        && source.type !== "official_api" && source.status === "healthy"
        && !(source.lastSuccessAt && Date.now() - source.lastSuccessAt > 30 * 60_000)).length,
      filteredSourceCount: new Set(rows.map((row) => row.source.id)).size,
      alertCount: db.select({ count: sql<number>`count(*)` }).from(alerts).where(eq(alerts.status, "new")).get()?.count || 0,
    },
    sentiment: sentiments,
    platforms: [...platformMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    sources: [...sourceMap.values()].sort((a, b) => b.count - a.count),
    trend: [...trendMap.values()].sort((a, b) => a.time - b.time),
    dataStatus: getDataStatus(),
  };
}

export function getDataStatus(): DataStatus {
  if (isDemo) return "demo";
  const allSources = db.select().from(sources).all().filter((source) => source.enabled && source.type !== "official_api");
  const item = db.select({ id: items.id }).from(items).limit(1).get();
  if (!item) return "empty";
  if (allSources.some((source) => source.status === "failed")) return "partial";
  const lastSuccess = Math.max(0, ...allSources.map((source) => source.lastSuccessAt || 0));
  if (!lastSuccess || Date.now() - lastSuccess > 30 * 60_000) return "stale";
  return "healthy";
}

export function getFilterMeta() {
  return {
    platforms: db.selectDistinct({ value: items.platform }).from(items).where(eq(items.status, "active")).all().map((row) => row.value),
    regions: db.selectDistinct({ value: items.regionCode }).from(items).where(eq(items.status, "active")).all().map((row) => row.value),
    topics: db.select().from(topics).orderBy(desc(topics.updatedAt)).all().map(serializeTopic),
    sources: db.select({ id: sources.id, name: sources.name, platform: sources.platform, status: sources.status, enabled: sources.enabled, lastSuccessAt: sources.lastSuccessAt }).from(sources)
      .where(isDemo ? eq(sources.type, "demo") : undefined).all()
      .map(({ lastSuccessAt, ...source }) => ({ ...source, stale: Boolean(lastSuccessAt && Date.now() - lastSuccessAt > 30 * 60_000) })),
  };
}

export function serializeTopic(topic: typeof topics.$inferSelect) {
  return {
    ...topic,
    includeKeywords: parseJson<string[]>(topic.includeKeywordsJson, []),
    excludeKeywords: parseJson<string[]>(topic.excludeKeywordsJson, []),
    platforms: parseJson<string[]>(topic.platformsJson, []),
    regions: parseJson<string[]>(topic.regionsJson, []),
  };
}

/** 对外 URL 统一脱敏：移除 userinfo、hash，删除 token/secret/key/auth/signature 等敏感 query。 */
function publicUrl(rawUrl: string | null | undefined): string {
  if (!rawUrl) return "";
  try {
    const url = new URL(rawUrl);
    url.username = "";
    url.password = "";
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/token|secret|password|passwd|api[-_]?key|access[-_]?key|auth|signature|\bkey\b/i.test(key)) url.searchParams.delete(key);
    }
    return url.toString();
  } catch { return ""; }
}

/** 异常消息中的 URL 同样脱敏，避免采集错误把带凭据的地址带出到前端。 */
function redactUrlsInText(text: string | null): string | null {
  if (!text) return text;
  return text.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => publicUrl(match) || "[链接已隐藏]");
}

export function getSourceList() {
  // 白名单 DTO：config 只挑出可公开展示的字段按条件展开，不输出 configJson 原文，
  // 因此 apiToken 等凭据与任意未知键都不会泄露；requiredEnv 仅是环境变量名，不含凭据值。
  const list = db.select().from(sources).where(isDemo ? eq(sources.type, "demo") : undefined).all().map((source) => {
    const config = parseJson<Record<string, unknown>>(source.configJson, {});
    return {
      id: source.id, name: source.name, adapterKey: source.adapterKey, type: source.type,
      platform: source.platform, baseUrl: publicUrl(source.baseUrl), regionCode: source.regionCode,
      enabled: source.enabled,
      config: {
        ...(typeof config.intervalMinutes === "number" ? { intervalMinutes: config.intervalMinutes } : {}),
        ...(typeof config.publisherGroup === "string" ? { publisherGroup: config.publisherGroup } : {}),
        ...(typeof config.category === "string" ? { category: config.category } : {}),
        ...(typeof config.sourceWeight === "number" ? { sourceWeight: config.sourceWeight } : {}),
        ...(Array.isArray(config.requiredEnv)
          ? { requiredEnv: config.requiredEnv.filter((key): key is string => typeof key === "string") }
          : {}),
      },
      status: source.status, lastStartedAt: source.lastStartedAt, lastSuccessAt: source.lastSuccessAt,
      lastItemAt: source.lastItemAt, lastErrorCode: source.lastErrorCode, lastErrorMessage: redactUrlsInText(source.lastErrorMessage),
      consecutiveFailures: source.consecutiveFailures,
      stale: Boolean(source.lastSuccessAt && Date.now() - source.lastSuccessAt > 30 * 60_000),
    };
  });
  // 按独立信源组、分类、名称排序；官方 API 扩展点统一排在最后，
  // 保持前端按 type 分区（公开来源 / 官方扩展点）的兼容语义。
  return list.sort((a, b) =>
    Number(a.type === "official_api") - Number(b.type === "official_api")
    || String(a.config.publisherGroup ?? "").localeCompare(String(b.config.publisherGroup ?? ""))
    || String(a.config.category ?? "").localeCompare(String(b.config.category ?? ""))
    || a.name.localeCompare(b.name));
}

export function getCollectionRuns(sourceId?: string) {
  const condition = sourceId ? eq(collectionRuns.sourceId, sourceId) : undefined;
  return db.select({ run: collectionRuns, sourceName: sources.name }).from(collectionRuns)
    .innerJoin(sources, eq(collectionRuns.sourceId, sources.id)).where(condition).orderBy(desc(collectionRuns.startedAt)).limit(100).all()
    .map(({ run, sourceName }) => ({ ...run, sourceName }));
}

export const alertFiltersSchema = z.object({
  status: z.enum(["new", "acknowledged"]).optional(),
  review: z.enum(["confirmed", "false_positive", "need_followup", "unreviewed"]).optional(),
});

export function getAlertList(options: z.infer<typeof alertFiltersSchema> & { limit?: number; cursor?: string } = {}) {
  const { status, review } = options;
  const condition = and(
    status ? eq(alerts.status, status) : undefined,
    review === "unreviewed" ? sql`${alertReviews.id} is null`
      : review ? eq(alertReviews.verdict, review) : undefined,
  );
  const limit = options.limit ?? 50;
  const offset = Math.max(0, Number(options.cursor ?? 0) || 0);
  const rows = db.select({ alert: alerts, eventTitle: events.title, ruleName: alertRules.name }).from(alerts)
    .leftJoin(events, eq(alerts.eventId, events.id)).leftJoin(alertRules, eq(alerts.ruleId, alertRules.id))
    .leftJoin(alertReviews, eq(alertReviews.alertId, alerts.id))
    .where(condition).orderBy(desc(alerts.triggeredAt), alerts.id).limit(limit).offset(offset).all()
    .map(({ alert, eventTitle, ruleName }) => ({ ...alert, eventTitle, ruleName, explanation: parseJson(alert.explanationJson, {}) }));
  const total = db.select({ count: sql<number>`count(*)` }).from(alerts)
    .leftJoin(alertReviews, eq(alertReviews.alertId, alerts.id)).where(condition).get()?.count || 0;
  const hasMore = offset + limit < total;
  return { items: rows, total, nextCursor: hasMore ? String(offset + limit) : null, hasMore };
}

export function getAlertRules() {
  return db.select().from(alertRules).orderBy(alertRules.type).all().map((rule) => ({ ...rule, config: parseJson(rule.configJson, {}) }));
}
