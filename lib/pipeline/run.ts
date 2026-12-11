import { and, desc, eq, gt, inArray, isNotNull, ne, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { alerts, collectionRuns, eventItems, eventMetricsHourly, events, items, sentimentResults, sources, topicItems, topics, type Event, type Item, type Source } from "@/lib/db/schema";
import { getCollector } from "@/lib/collectors/registry";
import { sourceConfig } from "@/lib/collectors/config";
import type { CollectedItem, SourceConfig } from "@/lib/collectors/types";
import { canonicalizeUrl, contentHash, detectRegion, normalizeText } from "./normalize";
import { evaluateContentFilter, matchKeywords } from "./filter";
import { compareNearDuplicate, simhash64 } from "./dedupe";
import { analyzeSentiment, SENTIMENT_ALGORITHM_VERSION } from "./sentiment";
import { buildTextFeatures, extractKeywords } from "./tokenize";
import { buildIdf, clusterSimilarity } from "./cluster";
import { calculateHeat, type HeatItem } from "./heat";
import { env, isDemo } from "@/lib/env";
import { now, parseJson, uid } from "@/lib/utils";
import { publishRealtime, withRealtimeBatch } from "@/lib/realtime/bus";
import { logger } from "@/lib/logger";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function itemTime(item: Pick<Item, "publishedAt" | "fetchedAt">) {
  return item.publishedAt ?? item.fetchedAt;
}

type SourceMeta = { publisherGroup?: string; sourceWeight?: number };

/** 从来源 configJson 读取 publisherGroup / sourceWeight，一次查询供该事件的全部热度计算复用。 */
function loadSourceMeta(): Map<string, SourceMeta> {
  const meta = new Map<string, SourceMeta>();
  for (const source of db.select({ id: sources.id, configJson: sources.configJson }).from(sources).all()) {
    const config = parseJson<Record<string, unknown>>(source.configJson, {});
    meta.set(source.id, {
      publisherGroup: typeof config.publisherGroup === "string" && config.publisherGroup ? config.publisherGroup : undefined,
      sourceWeight: typeof config.sourceWeight === "number" && Number.isFinite(config.sourceWeight) ? config.sourceWeight : undefined,
    });
  }
  return meta;
}

/** 构造热度输入；字段缺省时留空，由 heat.ts 回退到 sourceId 与权重 1（兼容旧数据）。 */
function toHeatItems(
  rows: readonly { item: Pick<Item, "sourceId" | "platform" | "publishedAt" | "fetchedAt"> }[],
  sourceMeta: ReadonlyMap<string, SourceMeta>,
): HeatItem[] {
  return rows.map(({ item }) => {
    const meta = sourceMeta.get(item.sourceId);
    return {
      sourceId: item.sourceId, platform: item.platform,
      publishedAt: item.publishedAt, fetchedAt: item.fetchedAt,
      publisherGroup: meta?.publisherGroup, sourceWeight: meta?.sourceWeight,
    };
  });
}

function exactDuplicate(input: { sourceId: string; externalId?: string; canonicalUrl: string; hash: string }) {
  if (input.externalId) {
    const found = db.select({ id: items.id }).from(items).where(and(eq(items.sourceId, input.sourceId), eq(items.externalId, input.externalId))).get();
    if (found) return found.id;
  }
  return db.select({ id: items.id }).from(items).where(eq(items.canonicalUrl, input.canonicalUrl)).get()?.id
    || db.select({ id: items.id }).from(items).where(eq(items.contentHash, input.hash)).get()?.id;
}

function nearDuplicate(title: string, content: string, hash: string, timestamp: number) {
  const candidates = db.select().from(items).where(and(eq(items.status, "active"), gt(items.fetchedAt, timestamp - 7 * DAY))).orderBy(desc(items.fetchedAt)).limit(500).all();
  for (const candidate of candidates) {
    const comparison = compareNearDuplicate(
      { title, content, simhash64: hash },
      { title: candidate.title, content: candidate.contentText, simhash64: candidate.simhash64 },
    );
    if (comparison.duplicate) return { id: candidate.id, comparison };
  }
  return undefined;
}

function matchTopics(itemId: string, item: typeof items.$inferSelect, topicId?: string) {
  // 指定 topicId 时只重算该话题，避免顺带遍历/重建所有 enabled 话题。
  const enabledTopics = topicId
    ? db.select().from(topics).where(eq(topics.id, topicId)).all()
    : db.select().from(topics).where(eq(topics.enabled, true)).all();
  for (const topic of enabledTopics) {
    const platforms = parseJson<string[]>(topic.platformsJson, []);
    const regions = parseJson<string[]>(topic.regionsJson, []);
    if (platforms.length && !platforms.includes(item.platform)) continue;
    if (regions.length && !regions.includes(item.regionCode)) continue;
    const result = matchKeywords(item, {
      includeKeywords: parseJson<string[]>(topic.includeKeywordsJson, []),
      excludeKeywords: parseJson<string[]>(topic.excludeKeywordsJson, []),
    });
    if (result.matched) {
      db.insert(topicItems).values({
        topicId: topic.id, itemId, matchScore: result.score,
        matchedKeywordsJson: JSON.stringify(result.matchedKeywords),
        matchExplanationJson: JSON.stringify(result.explanation), ruleVersion: "1",
      }).onConflictDoUpdate({ target: [topicItems.topicId, topicItems.itemId], set: { matchScore: result.score, matchedKeywordsJson: JSON.stringify(result.matchedKeywords), matchExplanationJson: JSON.stringify(result.explanation) } }).run();
    }
  }
}

function assignEvent(item: Item) {
  const features = buildTextFeatures(item.title, `${item.summary}\n${item.contentText}`);
  const recentEvents = db.select().from(events)
    .where(gt(events.lastSeenAt, itemTime(item) - 72 * HOUR))
    .orderBy(desc(events.lastSeenAt)).limit(250).all();
  const eventIds = recentEvents.map((event) => event.id);
  // 一次查询取出这些事件的 active 代表条目，避免逐事件 N+1；不再依赖 representativeItemId 的 innerJoin。
  const representativeRows = eventIds.length
    ? db.select({ eventId: eventItems.eventId, isRepresentative: eventItems.isRepresentative, item: items })
      .from(eventItems)
      .innerJoin(items, eq(eventItems.itemId, items.id))
      .where(and(inArray(eventItems.eventId, eventIds), eq(items.status, "active")))
      .all()
    : [];
  const eventById = new Map(recentEvents.map((event) => [event.id, event]));
  // 每个事件只保留一个代表：优先 isRepresentative，其次取时间最新，保持 250 候选上限。
  const representativeByEvent = new Map<string, { event: Event; item: Item; score: number }>();
  for (const row of representativeRows) {
    const event = eventById.get(row.eventId);
    if (!event) continue;
    const score = (row.isRepresentative ? 1 : 0) * 1e15 + itemTime(row.item);
    const existing = representativeByEvent.get(row.eventId);
    if (!existing || score > existing.score) representativeByEvent.set(row.eventId, { event, item: row.item, score });
  }
  const uniqueCandidates = [...representativeByEvent.values()];
  const idf = buildIdf([
    `${item.title}\n${item.contentText}`,
    ...uniqueCandidates.map(({ item: candidate }) => `${candidate.title}\n${candidate.contentText}`),
  ]);
  const newDocument = { id: item.id, title: item.title, content: item.contentText, publishedAt: itemTime(item), keywords: features.keywords };
  let best: { event: Event; similarity: ReturnType<typeof clusterSimilarity> } | undefined;
  for (const candidate of uniqueCandidates) {
    const similarity = clusterSimilarity(newDocument, {
      id: candidate.item.id,
      title: candidate.item.title,
      content: candidate.item.contentText,
      publishedAt: itemTime(candidate.item),
      keywords: parseJson<string[]>(candidate.event.keywordsJson, []),
    }, { idf, minScore: 0.68, minCommonKeywords: 1 });
    if (similarity.shouldMerge && (!best || similarity.score > best.similarity.score)) best = { event: candidate.event, similarity };
  }
  const timestamp = now();
  const eventId = best?.event.id || uid();
  if (!best) {
    db.insert(events).values({
      id: eventId, representativeItemId: item.id, title: item.title, summary: item.summary,
      keywordsJson: JSON.stringify(features.keywords.slice(0, 8)), firstSeenAt: itemTime(item), lastSeenAt: itemTime(item),
      itemCount: 0, sourceCount: 0, platformCount: 0, clusterVersion: "1", createdAt: timestamp, updatedAt: timestamp,
    }).run();
  }
  db.insert(eventItems).values({
    eventId, itemId: item.id, similarity: best?.similarity.score || 1, isRepresentative: !best,
    clusterExplanationJson: JSON.stringify(best?.similarity || { reason: "创建新事件", keywords: features.keywords }),
  }).run();
  refreshEvent(eventId);
  return eventId;
}

export function refreshEvent(eventId: string) {
  const rows = db.select({ item: items, sentiment: sentimentResults }).from(eventItems)
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .leftJoin(sentimentResults, eq(sentimentResults.itemId, items.id))
    .where(and(eq(eventItems.eventId, eventId), eq(items.status, "active"))).all();
  if (!rows.length) return;
  const sourceMeta = loadSourceMeta();
  const current = db.select().from(events).where(eq(events.id, eventId)).get();
  const representative = rows.find(({ item }) => item.id === current?.representativeItemId)?.item || rows[0].item;
  const counts = { positive: 0, neutral: 0, negative: 0 };
  let sentimentTotal = 0;
  for (const row of rows) {
    const label = row.sentiment?.label || "neutral";
    counts[label as keyof typeof counts] += 1;
    sentimentTotal += row.sentiment?.score || 0;
  }
  const heat = calculateHeat(toHeatItems(rows, sourceMeta), now());
  const timestamps = rows.map(({ item }) => itemTime(item));
  const sentimentScore = rows.length ? sentimentTotal / rows.length : 0;
  const sentimentLabel = sentimentScore > 0.1 ? "positive" : sentimentScore < -0.1 ? "negative" : "neutral";
  const keywords = extractKeywords(rows.map(({ item }) => `${item.title} ${item.title} ${item.summary}`).join("\n"), 8);
  db.update(events).set({
    representativeItemId: representative.id,
    title: representative.title,
    summary: representative.summary || representative.contentText.slice(0, 220),
    keywordsJson: JSON.stringify(keywords),
    firstSeenAt: Math.min(...timestamps), lastSeenAt: Math.max(...timestamps),
    itemCount: rows.length,
    sourceCount: new Set(rows.map(({ item }) => item.sourceId)).size,
    platformCount: new Set(rows.map(({ item }) => item.platform)).size,
    heatScore: heat.score, sentimentScore, sentimentLabel,
    positiveCount: counts.positive, neutralCount: counts.neutral, negativeCount: counts.negative,
    heatExplanationJson: JSON.stringify(heat), updatedAt: now(),
  }).where(eq(events.id, eventId)).run();

  // 逐小时分桶：每个 item 归入其 publishedAt ?? fetchedAt 所在的小时，统计该小时的
  // itemCount / sourceCount / 情感分布 / heatScore，而不是只写当前小时桶并用 itemCount60m 覆盖。
  const buckets = new Map<number, {
    rows: typeof rows;
    sourceIds: Set<string>;
    positive: number; neutral: number; negative: number;
  }>();
  for (const row of rows) {
    const bucketStart = Math.floor(itemTime(row.item) / HOUR) * HOUR;
    let bucket = buckets.get(bucketStart);
    if (!bucket) {
      bucket = { rows: [], sourceIds: new Set(), positive: 0, neutral: 0, negative: 0 };
      buckets.set(bucketStart, bucket);
    }
    bucket.rows.push(row);
    bucket.sourceIds.add(row.item.sourceId);
    const label = row.sentiment?.label || "neutral";
    if (label === "positive") bucket.positive += 1;
    else if (label === "negative") bucket.negative += 1;
    else bucket.neutral += 1;
  }
  // 刷新幂等：先把该事件所有历史桶清零，再按当前簇 upsert 实际有数据的桶，
  // 使已失效（如条目被过滤）的旧小时不再残留统计，避免旧发布时间污染。
  db.update(eventMetricsHourly).set({
    itemCount: 0, sourceCount: 0, positiveCount: 0, neutralCount: 0, negativeCount: 0, heatScore: 0, dataComplete: false,
  }).where(eq(eventMetricsHourly.eventId, eventId)).run();
  for (const [bucketStart, bucket] of buckets) {
    const bucketHeat = calculateHeat(toHeatItems(bucket.rows, sourceMeta), bucketStart + HOUR);
    db.insert(eventMetricsHourly).values({
      eventId, bucketStart,
      itemCount: bucket.rows.length,
      sourceCount: bucket.sourceIds.size,
      positiveCount: bucket.positive, neutralCount: bucket.neutral, negativeCount: bucket.negative,
      heatScore: bucketHeat.score, dataComplete: true,
    }).onConflictDoUpdate({
      target: [eventMetricsHourly.eventId, eventMetricsHourly.bucketStart],
      set: {
        itemCount: bucket.rows.length, sourceCount: bucket.sourceIds.size,
        positiveCount: bucket.positive, neutralCount: bucket.neutral, negativeCount: bucket.negative,
        heatScore: bucketHeat.score, dataComplete: true,
      },
    }).run();
  }
  publishRealtime("event.updated", { eventId, heatScore: heat.score, lastSeenAt: Math.max(...timestamps) });
}

async function processItem(raw: CollectedItem, source: Source, config: SourceConfig) {
  const timestamp = now();
  const title = normalizeText(raw.title);
  const summary = normalizeText(raw.summary || "").slice(0, 600);
  const contentText = normalizeText(raw.contentText || summary).slice(0, 50_000);
  const url = canonicalizeUrl(raw.url, config.url);
  const hash = contentHash(title, contentText || summary);
  const simhash = simhash64(`${title}\n${contentText || summary}`);
  const duplicate = exactDuplicate({ sourceId: source.id, externalId: raw.externalId, canonicalUrl: url, hash });
  if (duplicate) return { outcome: "duplicate" as const };
  const near = nearDuplicate(title, contentText || summary, simhash, timestamp);
  if (near) return { outcome: "duplicate" as const };
  const filter = evaluateContentFilter({ title, summary, contentText, url });
  const itemId = uid();
  const publishedAt = raw.publishedAt && Number.isFinite(raw.publishedAt) ? raw.publishedAt : null;
  const staleCutoff = timestamp - env.MAX_ARTICLE_AGE_DAYS * DAY;
  // 发布时间过旧的条目直接过滤：不入库为 active，也不参与情感/话题/聚类分析。
  const stale = publishedAt !== null && publishedAt < staleCutoff;
  const filtered = filter.filtered || stale;
  const filterReasonJson = filtered
    ? JSON.stringify(stale
      ? { ...filter, reason: "发布时间过旧", publishedAt, maxArticleAgeDays: env.MAX_ARTICLE_AGE_DAYS, threshold: staleCutoff }
      : filter)
    : null;
  const region = source.regionCode !== "unknown" ? source.regionCode : detectRegion(`${title}\n${summary}\n${contentText}`);
  const item: Item = {
    id: itemId, sourceId: source.id, externalId: raw.externalId || null, url: raw.url, canonicalUrl: url,
    title, summary: summary || contentText.slice(0, 240), contentText, author: raw.author || null,
    language: raw.language || "zh-CN", publishedAt, fetchedAt: timestamp, updatedAt: timestamp,
    timeBasis: publishedAt ? "published" : "fetched", platform: source.platform, regionCode: region,
    contentHash: hash, simhash64: simhash, status: filtered ? "filtered" : "active",
    filterReasonJson, duplicateOfId: null,
    sourceMetadataJson: JSON.stringify(raw.metadata || {}), isDemo: isDemo,
  };
  const processed = await withRealtimeBatch(() => db.transaction(() => {
    db.insert(items).values(item).run();
    if (filtered) return { outcome: "filtered" as const, itemId, eventId: undefined };
    const sentiment = analyzeSentiment(`${title}\n${summary}\n${contentText.slice(0, 5000)}`);
    db.insert(sentimentResults).values({ itemId, label: sentiment.label, score: sentiment.score, confidence: sentiment.confidence, algorithmVersion: SENTIMENT_ALGORITHM_VERSION, evidenceJson: JSON.stringify(sentiment.evidence) }).run();
    matchTopics(itemId, item);
    const eventId = assignEvent(item);
    return { outcome: "inserted" as const, itemId, eventId };
  }));
  if (processed.outcome === "inserted") publishRealtime("item.created", { itemId, eventId: processed.eventId, sourceId: source.id, title: item.title });
  return processed;
}

const runningSources = new Set<string>();

export async function collectSource(sourceId: string, triggerType = "manual") {
  if (runningSources.has(sourceId)) throw new Error("该来源正在采集中");
  const source = db.select().from(sources).where(eq(sources.id, sourceId)).get();
  if (!source) throw new Error("数据源不存在");
  const config = sourceConfig(source);
  if (isDemo || source.type === "demo") throw new Error("演示模式使用固定数据，不执行网络采集");
  if (!source.enabled || source.type === "official_api") throw new Error(source.type === "official_api" ? "官方接口未配置或尚未启用" : "数据源已停用");
  runningSources.add(sourceId);
  const startedAt = now();
  const runId = uid();
  db.insert(collectionRuns).values({ id: runId, sourceId, triggerType, startedAt, status: "running" }).run();
  db.update(sources).set({ status: "collecting", lastStartedAt: startedAt, lastErrorCode: null, lastErrorMessage: null }).where(eq(sources.id, sourceId)).run();
  publishRealtime("source.status", { sourceId, status: "collecting" });
  const counts = { fetchedCount: 0, insertedCount: 0, duplicateCount: 0, filteredCount: 0 };
  let processingErrors = 0;
  let processingErrorMessage = "";
  try {
    const result = await getCollector(source.adapterKey).collect(source, config);
    counts.fetchedCount = result.items.length;
    for (const raw of result.items) {
      try {
        const processed = await processItem(raw, source, config);
        if (processed.outcome === "inserted") counts.insertedCount++;
        else if (processed.outcome === "filtered") counts.filteredCount++;
        else counts.duplicateCount++;
      } catch (error) {
        processingErrors++;
        processingErrorMessage ||= error instanceof Error ? error.message : "条目处理失败";
        logger.warn({ err: error, sourceId, url: raw.url }, "item processing failed");
      }
    }
    const finishedAt = now();
    const hasErrors = processingErrors > 0;
    const errorMessage = hasErrors ? `${processingErrors} 条条目处理失败：${processingErrorMessage}`.slice(0, 500) : null;
    db.update(collectionRuns).set({
      ...counts, status: hasErrors ? "partial" : "success", finishedAt,
      durationMs: finishedAt - startedAt, errorCode: hasErrors ? "ITEM_PROCESSING_FAILED" : null, errorMessage,
    }).where(eq(collectionRuns.id, runId)).run();
    db.update(sources).set({
      status: hasErrors ? "failed" : "healthy",
      lastSuccessAt: hasErrors ? source.lastSuccessAt : finishedAt,
      lastItemAt: counts.insertedCount > 0 ? finishedAt : source.lastItemAt,
      consecutiveFailures: hasErrors ? source.consecutiveFailures + 1 : 0,
      lastErrorCode: hasErrors ? "ITEM_PROCESSING_FAILED" : null,
      lastErrorMessage: errorMessage,
      etag: hasErrors ? null : result.etag || source.etag,
      lastModified: hasErrors ? null : result.lastModified || source.lastModified,
      updatedAt: finishedAt,
    }).where(eq(sources.id, sourceId)).run();
    publishRealtime("source.status", { sourceId, status: hasErrors ? "failed" : "healthy", counts, processingErrors, message: errorMessage });
    return { runId, ...counts, processingErrors, notModified: result.notModified || false };
  } catch (error) {
    const finishedAt = now();
    const message = error instanceof Error ? error.message : "采集失败";
    db.update(collectionRuns).set({ ...counts, status: "failed", finishedAt, durationMs: finishedAt - startedAt, errorCode: "COLLECT_FAILED", errorMessage: message }).where(eq(collectionRuns.id, runId)).run();
    db.update(sources).set({ status: "failed", consecutiveFailures: source.consecutiveFailures + 1, lastErrorCode: "COLLECT_FAILED", lastErrorMessage: message.slice(0, 500) }).where(eq(sources.id, sourceId)).run();
    publishRealtime("source.status", { sourceId, status: "failed", message });
    throw error;
  } finally {
    runningSources.delete(sourceId);
  }
}

export async function collectAllEnabled(triggerType = "schedule") {
  const enabled = db.select().from(sources).where(and(eq(sources.enabled, true), ne(sources.type, "official_api"))).all();
  const results = [];
  for (const source of enabled) {
    try { results.push({ sourceId: source.id, result: await collectSource(source.id, triggerType) }); }
    catch (error) { results.push({ sourceId: source.id, error: error instanceof Error ? error.message : "failed" }); }
  }
  return results;
}

export function refreshAllHeat() {
  const recentEvents = db.select({ id: events.id }).from(events).where(gt(events.lastSeenAt, now() - 7 * DAY)).all();
  for (const event of recentEvents) refreshEvent(event.id);
  return recentEvents.length;
}

export function reprocessTopic(topicId: string) {
  const topic = db.select().from(topics).where(eq(topics.id, topicId)).get();
  if (!topic) throw new Error("话题不存在");
  // 整段重算放在一个事务里，且只针对目标话题，避免重建其它话题的 topic_items。
  return db.transaction(() => {
    db.delete(topicItems).where(eq(topicItems.topicId, topicId)).run();
    const activeItems = db.select().from(items).where(eq(items.status, "active")).all();
    for (const item of activeItems) matchTopics(item.id, item, topicId);
    return { processed: activeItems.length };
  });
}

export function removeEmptyEvents() {
  const empty = and(
    eq(events.itemCount, 0),
    sql`not exists (select 1 from event_items where event_items.event_id = ${events.id})`,
  );
  return db.transaction((tx) => {
    const emptyIds = tx.select({ id: events.id }).from(events).where(empty);
    tx.update(alerts).set({ eventId: null }).where(inArray(alerts.eventId, emptyIds)).run();
    return tx.delete(events).where(empty).run().changes;
  });
}

/** 显式离线维护：按现有算法重建全部 active 条目的事件关联与指标。 */
export function rebuildAllEvents() {
  const activeItems = db.select().from(items).where(eq(items.status, "active"))
    .orderBy(items.publishedAt, items.fetchedAt, items.id).all();
  const startedAt = now();
  db.transaction(() => {
    db.update(alerts).set({ eventId: null }).where(isNotNull(alerts.eventId)).run();
    db.delete(eventMetricsHourly).run();
    db.delete(eventItems).run();
    db.delete(events).run();
    for (const item of activeItems) assignEvent(item);
  });
  return {
    processedItems: activeItems.length,
    eventCount: db.select({ id: events.id }).from(events).all().length,
    durationMs: now() - startedAt,
  };
}
