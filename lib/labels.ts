import { createHash } from "node:crypto";
import { and, asc, desc, eq, gt, inArray, lt, or, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { annotationCases, annotationDecisions, eventItems, events, items, storyClusterEvents } from "@/lib/db/schema";
import { buildIdf, clusterSimilarity } from "@/lib/pipeline/cluster";
import { normalizeText } from "@/lib/pipeline/normalize";
import { DEFAULT_STOPWORDS, tokenize } from "@/lib/pipeline/tokenize";
import { getDataStatus } from "@/lib/queries";
import { now, parseJson, uid } from "@/lib/utils";
import type { DataStatus } from "@/lib/types";

// 人工标注评估工作台的服务端逻辑：只读真实 items/events/story_clusters 生成候选，
// 只写 annotation_cases / annotation_decisions，不改动任何既有表结构与数据。

const HOUR = 3_600_000;
/** 参与事件对候选计算的活跃条目上限：控制 O(n²) 相似度计算的规模。 */
const ITEM_POOL_LIMIT = 120;
/** 参与相似度计算的正文长度上限，避免超长正文拖慢 O(n²) 批量计算。 */
const MAX_CONTENT_CHARS = 600;
/** 评估可信所需的最少「有效事件对标注」（同一事件 / 不同事件，不含跳过）。 */
export const MIN_RECOMMENDED_LABELED = 20;

type CaseRow = typeof annotationCases.$inferSelect;
type DecisionRow = typeof annotationDecisions.$inferSelect;

const DECISION_LABELS = new Set(["same", "different", "skip"]);

function round(value: number, digits = 4): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/** 由两个事件 / 条目 ID 得到确定性案例 ID：排序后哈希，保证同一对只生成一次。 */
function pairId(kind: "event_pair" | "story_pair", leftId: string, rightId: string): string {
  const [a, b] = [leftId, rightId].sort();
  return `label-${createHash("sha256").update(`${kind}:${a}|${b}`).digest("hex").slice(0, 24)}`;
}

/** 标题词项集合的 Jaccard（clusterSimilarity 的 titleScore 是 Jaccard+Dice 混合，这里给出纯 Jaccard）。 */
function titleJaccard(left: string, right: string): number {
  const a = new Set(tokenize(left));
  const b = new Set(tokenize(right));
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) if (b.has(token)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function normalizeKeywords(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const token = value.normalize("NFKC").trim().toLocaleLowerCase("zh-CN");
    if (!token || seen.has(token) || DEFAULT_STOPWORDS.has(token)) continue;
    seen.add(token);
    result.push(token);
  }
  return result;
}

// ---- 返回 DTO（结构由 lib/client/label-types.ts 在前端独立声明，二者不互相 import） ----

export interface LabelDecisionDto {
  id: string;
  caseId: string;
  label: string;
  reviewer: string | null;
  note: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface LabelCaseDto {
  id: string;
  kind: string;
  leftId: string;
  rightId: string | null;
  leftTitle: string;
  rightTitle: string | null;
  similarity: number | null;
  commonKeywordsJson: string | null;
  contextJson: string | null;
  source: string;
  status: string;
  createdAt: number;
  decision: LabelDecisionDto | null;
  /** 解析后的共同关键词，供前端直接展示。 */
  commonKeywords: string[];
  /** 解析后的上下文，供前端直接展示。 */
  context: Record<string, unknown>;
}

function toDecisionDto(row: DecisionRow): LabelDecisionDto {
  return {
    id: row.id, caseId: row.caseId, label: row.label, reviewer: row.reviewer,
    note: row.note, createdAt: row.createdAt, updatedAt: row.updatedAt,
  };
}

function toLabelCase(row: CaseRow, decision: DecisionRow | null): LabelCaseDto {
  return {
    id: row.id, kind: row.kind, leftId: row.leftId, rightId: row.rightId,
    leftTitle: row.leftTitle, rightTitle: row.rightTitle, similarity: row.similarity,
    commonKeywordsJson: row.commonKeywordsJson, contextJson: row.contextJson,
    source: row.source, status: row.status, createdAt: row.createdAt,
    decision: decision ? toDecisionDto(decision) : null,
    commonKeywords: parseJson<string[]>(row.commonKeywordsJson, []),
    context: parseJson<Record<string, unknown>>(row.contextJson, {}),
  };
}

// ---- 候选生成 ----

interface EventPairCandidate {
  id: string;
  kind: "event_pair";
  leftId: string;
  rightId: string;
  leftTitle: string;
  rightTitle: string;
  similarity: number;
  commonKeywords: string[];
  context: Record<string, unknown>;
  randomKey: string;
}

interface StoryPairCandidate {
  id: string;
  kind: "story_pair";
  leftId: string;
  rightId: string;
  leftTitle: string;
  rightTitle: string;
  similarity: number;
  commonKeywords: string[];
  context: Record<string, unknown>;
}

export interface GenerateLabelCasesResult {
  /** 本次实际新增的案例数（幂等：已存在的不重复写入）。 */
  generated: number;
  eventPairs: number;
  storyPairs: number;
  /** 本次尝试写入的候选数（含与已有案例冲突被忽略的）。 */
  attempted: number;
}

interface CaseInsertRow {
  id: string;
  kind: string;
  leftId: string;
  rightId: string;
  leftTitle: string;
  rightTitle: string;
  similarity: number;
  commonKeywordsJson: string;
  contextJson: string;
  source: string;
  status: string;
  createdAt: number;
}

function toInsertRow(candidate: EventPairCandidate | StoryPairCandidate, timestamp: number): CaseInsertRow {
  return {
    id: candidate.id,
    kind: candidate.kind,
    leftId: candidate.leftId,
    rightId: candidate.rightId,
    leftTitle: candidate.leftTitle,
    rightTitle: candidate.rightTitle,
    similarity: candidate.similarity,
    commonKeywordsJson: JSON.stringify(candidate.commonKeywords),
    contextJson: JSON.stringify(candidate.context),
    source: candidate.kind === "event_pair" ? "real_items" : "story_clusters",
    status: "pending",
    createdAt: timestamp,
  };
}

function pushUnique(
  target: Array<EventPairCandidate | StoryPairCandidate>,
  source: readonly EventPairCandidate[],
  max: number,
  seen: Set<string>,
  cap: number,
) {
  let remaining = max;
  for (const candidate of source) {
    if (remaining <= 0 || target.length >= cap) break;
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    target.push(candidate);
    remaining -= 1;
  }
}

/** 生成事件对待标注候选：来自真实 active items，相似度高 / 低 / 随机三档。 */
function buildEventPairCandidates(eventBudget: number): EventPairCandidate[] {
  if (eventBudget <= 0) return [];
  const activeItems = db.select({
    id: items.id, title: items.title, summary: items.summary, contentText: items.contentText,
    publishedAt: items.publishedAt, fetchedAt: items.fetchedAt,
  }).from(items).where(eq(items.status, "active"))
    .orderBy(desc(items.fetchedAt), asc(items.id))
    .limit(ITEM_POOL_LIMIT).all();

  // 每个条目当前所属事件（eventItems.itemId 唯一），写入 contextJson 作为「当前事件 ID」。
  const eventLinks = db.select({ itemId: eventItems.itemId, eventId: eventItems.eventId }).from(eventItems).all();
  const eventIdByItem = new Map(eventLinks.map((link) => [link.itemId, link.eventId]));

  const documents = activeItems.map((item) => {
    const summary = normalizeText(item.summary || item.contentText).slice(0, 220);
    const content = `${item.summary}\n${item.contentText}`.slice(0, MAX_CONTENT_CHARS);
    return {
      id: item.id,
      title: item.title,
      summary,
      content,
      publishedAt: item.publishedAt ?? item.fetchedAt,
      eventId: eventIdByItem.get(item.id) ?? null,
    };
  });
  const idf = buildIdf(documents.map((document) => `${document.title}\n${document.content}`));

  const candidates: EventPairCandidate[] = [];
  for (let i = 0; i < documents.length; i += 1) {
    for (let j = i + 1; j < documents.length; j += 1) {
      const left = documents[i];
      const right = documents[j];
      const similarity = clusterSimilarity(
        { id: left.id, title: left.title, content: left.content, publishedAt: left.publishedAt },
        { id: right.id, title: right.title, content: right.content, publishedAt: right.publishedAt },
        { idf, minScore: 0, minCommonKeywords: 0 },
      );
      // 只保留至少共享一个关键词的对，避免大量毫无语义关联的噪声样本。
      if (similarity.commonKeywords.length === 0) continue;
      const id = pairId("event_pair", left.id, right.id);
      const timeDiffHours = Math.abs(left.publishedAt - right.publishedAt) / HOUR;
      candidates.push({
        id,
        kind: "event_pair",
        leftId: left.id,
        rightId: right.id,
        leftTitle: left.title,
        rightTitle: right.title,
        similarity: round(similarity.score),
        commonKeywords: similarity.commonKeywords,
        context: {
          titleJaccard: round(titleJaccard(left.title, right.title)),
          contentSimilarity: round(similarity.contentScore),
          timeDiffHours: round(timeDiffHours, 3),
          titleScore: round(similarity.titleScore),
          timeScore: round(similarity.timeScore),
          leftEventId: left.eventId,
          rightEventId: right.eventId,
          leftSummary: left.summary,
          rightSummary: right.summary,
          sameEvent: left.eventId !== null && left.eventId === right.eventId,
          commonKeywordCount: similarity.commonKeywords.length,
          leftPublishedAt: left.publishedAt,
          rightPublishedAt: right.publishedAt,
        },
        randomKey: createHash("sha256").update(`${id}:random`).digest("hex"),
      });
    }
  }

  const byScore = [...candidates].sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id));
  const byRandom = [...candidates].sort((a, b) => a.randomKey.localeCompare(b.randomKey) || a.id.localeCompare(b.id));
  const picks: EventPairCandidate[] = [];
  const seen = new Set<string>();
  const perTier = Math.ceil(eventBudget / 3);
  pushUnique(picks, byScore, perTier, seen, eventBudget);                 // 高相似度
  pushUnique(picks, [...byScore].reverse(), perTier, seen, eventBudget);  // 低相似度
  pushUnique(picks, byRandom, perTier, seen, eventBudget);                // 确定性随机
  // 三档未凑满时用剩余候选按相似度补齐，保证尽量达到配额。
  pushUnique(picks, byScore, eventBudget, seen, eventBudget);
  return picks;
}

/** 生成少量议题对候选：来自 story_clusters 的簇内 / 跨簇事件对。 */
function buildStoryPairCandidates(storyBudget: number): StoryPairCandidate[] {
  if (storyBudget <= 0) return [];
  const links = db.select({ storyId: storyClusterEvents.storyId, eventId: storyClusterEvents.eventId }).from(storyClusterEvents).all();
  const eventRows = db.select({ id: events.id, title: events.title, keywordsJson: events.keywordsJson }).from(events).all();
  if (links.length === 0 || eventRows.length === 0) return [];

  const eventMap = new Map(eventRows.map((event) => [event.id, {
    title: event.title,
    keywords: normalizeKeywords(parseJson<string[]>(event.keywordsJson, [])),
  }]));

  const eventsByStory = new Map<string, string[]>();
  for (const link of links) {
    const list = eventsByStory.get(link.storyId) ?? [];
    list.push(link.eventId);
    eventsByStory.set(link.storyId, list);
  }
  const sortedStories = [...eventsByStory.entries()]
    .map(([storyId, ids]) => ({ storyId, ids: [...new Set(ids)].sort() }))
    .sort((a, b) => a.storyId.localeCompare(b.storyId));

  const makePair = (
    leftId: string, rightId: string, leftStoryId: string, rightStoryId: string,
  ): StoryPairCandidate | null => {
    const left = eventMap.get(leftId);
    const right = eventMap.get(rightId);
    if (!left || !right || leftId === rightId) return null;
    const rightSet = new Set(right.keywords);
    const common = left.keywords.filter((keyword) => rightSet.has(keyword)).sort();
    const union = new Set([...left.keywords, ...right.keywords]).size;
    const jaccard = union ? common.length / union : 0;
    const sameStory = leftStoryId === rightStoryId;
    return {
      id: pairId("story_pair", leftId, rightId),
      kind: "story_pair",
      leftId, rightId,
      leftTitle: left.title,
      rightTitle: right.title,
      similarity: round(jaccard),
      commonKeywords: common,
      context: {
        commonKeywordCount: common.length,
        keywordJaccard: round(jaccard),
        sameStory,
        leftStoryId,
        rightStoryId,
      },
    };
  };

  // 簇内对：同一议题簇内的事件两两配对。
  const inner: StoryPairCandidate[] = [];
  for (const story of sortedStories) {
    for (let i = 0; i < story.ids.length; i += 1) {
      for (let j = i + 1; j < story.ids.length; j += 1) {
        const pair = makePair(story.ids[i], story.ids[j], story.storyId, story.storyId);
        if (pair) inner.push(pair);
      }
    }
  }
  inner.sort((a, b) => a.id.localeCompare(b.id));

  // 跨簇对：取每个簇的代表事件（首个），与其他簇代表配对。
  const representatives = sortedStories
    .map((story) => ({ storyId: story.storyId, eventId: story.ids[0] }))
    .filter((rep) => rep.eventId)
    .slice(0, 60);
  const cross: StoryPairCandidate[] = [];
  for (let i = 0; i < representatives.length; i += 1) {
    for (let j = i + 1; j < representatives.length; j += 1) {
      const pair = makePair(representatives[i].eventId, representatives[j].eventId, representatives[i].storyId, representatives[j].storyId);
      if (pair) cross.push(pair);
    }
  }
  cross.sort((a, b) => a.id.localeCompare(b.id));

  const seen = new Set<string>();
  const picks: StoryPairCandidate[] = [];
  const innerTake = Math.ceil(storyBudget / 2);
  const crossTake = storyBudget - innerTake;
  const take = (source: StoryPairCandidate[], max: number) => {
    let remaining = max;
    for (const candidate of source) {
      if (remaining <= 0 || picks.length >= storyBudget) break;
      if (seen.has(candidate.id)) continue;
      seen.add(candidate.id);
      picks.push(candidate);
      remaining -= 1;
    }
  };
  take(inner, innerTake);
  take(cross, crossTake);
  // 某一类不足时用另一类补齐。
  take(inner, storyBudget);
  take(cross, storyBudget);
  return picks;
}

/**
 * 生成待标注候选并写入 annotation_cases。
 * - 幂等：案例 ID 由两个 ID 的确定性哈希得到，重复执行通过 onConflictDoNothing 跳过已存在案例，
 *   不会覆盖已标注案例的 status 与决策。
 * - 只生成候选，不生成任何人工标签，全部 status=pending；不伪造结论。
 */
export function generateLabelCases(limit = 300): GenerateLabelCasesResult {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
  const storyBudget = Math.min(24, Math.round(safeLimit * 0.08));
  const eventBudget = safeLimit - storyBudget;

  const eventCandidates = buildEventPairCandidates(eventBudget);
  const storyCandidates = buildStoryPairCandidates(storyBudget);
  const timestamp = now();

  const eventRows = eventCandidates.map((candidate) => toInsertRow(candidate, timestamp));
  const storyRows = storyCandidates.map((candidate) => toInsertRow(candidate, timestamp));
  const eventPairs = eventRows.length
    ? Number(db.insert(annotationCases).values(eventRows).onConflictDoNothing().run().changes ?? 0)
    : 0;
  const storyPairs = storyRows.length
    ? Number(db.insert(annotationCases).values(storyRows).onConflictDoNothing().run().changes ?? 0)
    : 0;

  // buildEventPairCandidates / buildStoryPairCandidates 已分别按 eventBudget / storyBudget 配额裁剪，
  // 二者之和即 safeLimit，故写入总数不超过 limit。
  return {
    generated: eventPairs + storyPairs,
    eventPairs,
    storyPairs,
    attempted: eventRows.length + storyRows.length,
  };
}

// ---- 查询 ----

export interface LabelCasesOptions {
  kind?: string;
  status?: string;
  limit?: number;
  cursor?: string;
  pagination?: "keyset";
}

export interface LabelCasesResult {
  items: LabelCaseDto[];
  /** 当前筛选条件下的案例总数（用于分页）。 */
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
  /** 全局（不受筛选影响）已标注 / 待标注数量。 */
  labeledCount: number;
  pendingCount: number;
  dataStatus: DataStatus;
}

function enrichLabelContexts(cases: LabelCaseDto[]): LabelCaseDto[] {
  const itemIds = new Set<string>();
  const eventIds = new Set<string>();
  for (const item of cases) {
    if (item.kind === "event_pair") {
      itemIds.add(item.leftId);
      if (item.rightId) itemIds.add(item.rightId);
    } else if (item.kind === "story_pair") {
      eventIds.add(item.leftId);
      if (item.rightId) eventIds.add(item.rightId);
    }
  }

  const itemSummaryMap = new Map<string, string>();
  const itemEventMap = new Map<string, string>();
  if (itemIds.size > 0) {
    const idList = [...itemIds];
    for (const row of db.select({ id: items.id, summary: items.summary, contentText: items.contentText }).from(items).where(inArray(items.id, idList)).all()) {
      itemSummaryMap.set(row.id, normalizeText(row.summary || row.contentText).slice(0, 220));
    }
    for (const link of db.select({ itemId: eventItems.itemId, eventId: eventItems.eventId }).from(eventItems).where(inArray(eventItems.itemId, idList)).all()) {
      itemEventMap.set(link.itemId, link.eventId);
    }
  }

  const eventSummaryMap = new Map<string, string>();
  if (eventIds.size > 0) {
    for (const row of db.select({ id: events.id, summary: events.summary }).from(events).where(inArray(events.id, [...eventIds])).all()) {
      eventSummaryMap.set(row.id, normalizeText(row.summary).slice(0, 220));
    }
  }

  return cases.map((entry) => {
    const nextContext = { ...entry.context };
    if (entry.kind === "event_pair") {
      if (typeof nextContext.leftSummary !== "string") {
        const s = itemSummaryMap.get(entry.leftId);
        if (s) nextContext.leftSummary = s;
      }
      if (entry.rightId && typeof nextContext.rightSummary !== "string") {
        const s = itemSummaryMap.get(entry.rightId);
        if (s) nextContext.rightSummary = s;
      }
      const left = itemEventMap.get(entry.leftId);
      const right = entry.rightId ? itemEventMap.get(entry.rightId) : undefined;
      nextContext.leftEventId = left ?? null;
      nextContext.rightEventId = right ?? null;
      nextContext.sameEvent = left && right ? left === right : null;
    } else if (entry.kind === "story_pair") {
      if (typeof nextContext.leftSummary !== "string") {
        const s = eventSummaryMap.get(entry.leftId);
        if (s) nextContext.leftSummary = s;
      }
      if (entry.rightId && typeof nextContext.rightSummary !== "string") {
        const s = eventSummaryMap.get(entry.rightId);
        if (s) nextContext.rightSummary = s;
      }
      nextContext.leftEventId = eventSummaryMap.has(entry.leftId) ? entry.leftId : null;
      nextContext.rightEventId = entry.rightId && eventSummaryMap.has(entry.rightId) ? entry.rightId : null;
    }
    return {
      ...entry,
      context: nextContext,
    };
  });
}

/** 默认兼容偏移量；交互队列按创建时间和 ID 续页，前页案例被处理后仍可连续读取。 */
export function getLabelCases(options: LabelCasesOptions = {}): LabelCasesResult {
  const limit = Math.max(1, Math.min(100, Math.floor(options.limit ?? 20)));
  const anchor = options.cursor?.match(/^(\d+):(.+)$/);
  const offset = anchor ? 0 : Math.max(0, Number(options.cursor ?? 0) || 0);
  const after = anchor ? or(
    lt(annotationCases.createdAt, Number(anchor[1])),
    and(eq(annotationCases.createdAt, Number(anchor[1])), gt(annotationCases.id, anchor[2])),
  ) : undefined;
  const where = and(
    options.kind ? eq(annotationCases.kind, options.kind) : undefined,
    options.status ? eq(annotationCases.status, options.status) : undefined,
  );

  const total = Number(db.select({ count: sql<number>`count(*)` }).from(annotationCases).where(where).get()?.count ?? 0);
  const page = db.select().from(annotationCases).where(and(where, after))
    .orderBy(desc(annotationCases.createdAt), asc(annotationCases.id))
    .limit(limit + 1).offset(offset).all();
  const rows = page.slice(0, limit);
  const ids = rows.map((row) => row.id);
  const decisions = ids.length
    ? db.select().from(annotationDecisions).where(inArray(annotationDecisions.caseId, ids)).all()
    : [];
  const decisionMap = new Map(decisions.map((decision) => [decision.caseId, decision]));
  const cases = enrichLabelContexts(rows.map((row) => toLabelCase(row, decisionMap.get(row.id) ?? null)));

  let labeledCount = 0;
  let pendingCount = 0;
  for (const row of db.select({ status: annotationCases.status, count: sql<number>`count(*)` })
    .from(annotationCases).groupBy(annotationCases.status).all()) {
    if (row.status === "labeled") labeledCount = Number(row.count);
    else if (row.status === "pending") pendingCount = Number(row.count);
  }

  const hasMore = page.length > limit;
  const last = rows.at(-1);
  const nextCursor = hasMore && last
    ? (options.pagination === "keyset" || anchor ? `${last.createdAt}:${last.id}` : String(offset + limit))
    : null;
  return {
    items: cases,
    total,
    nextCursor,
    hasMore,
    labeledCount,
    pendingCount,
    dataStatus: getDataStatus(),
  };
}

// ---- 决策保存 ----

export interface LabelDecisionInput {
  label: string;
  note?: string;
  reviewer?: string;
}

/** 事务内 upsert 决策并把案例状态置为 labeled；返回更新后的案例，案例不存在时返回 null。 */
export function saveLabelDecision(caseId: string, input: LabelDecisionInput): LabelCaseDto | null {
  if (!DECISION_LABELS.has(input.label)) throw new Error("不支持的标注标签");
  const existing = db.select().from(annotationCases).where(eq(annotationCases.id, caseId)).get();
  if (!existing) return null;

  const timestamp = now();
  const note = input.note?.slice(0, 2000) || null;
  const reviewer = input.reviewer?.trim() || "local";
  db.transaction((tx) => {
    tx.insert(annotationDecisions).values({
      id: uid(), caseId, label: input.label, reviewer, note, createdAt: timestamp, updatedAt: timestamp,
    }).onConflictDoUpdate({
      target: annotationDecisions.caseId,
      set: { label: input.label, reviewer, ...(input.note === undefined ? {} : { note }), updatedAt: timestamp },
    }).run();
    tx.update(annotationCases).set({ status: "labeled" }).where(eq(annotationCases.id, caseId)).run();
  });

  const decision = db.select().from(annotationDecisions).where(eq(annotationDecisions.caseId, caseId)).get() ?? null;
  const updated = db.select().from(annotationCases).where(eq(annotationCases.id, caseId)).get();
  return updated ? enrichLabelContexts([toLabelCase(updated, decision)])[0] : null;
}

// ---- 评估 ----

export interface ThresholdMetric {
  threshold: number;
  precision: number;
  recall: number;
  f1: number;
  truePositive: number;
  falsePositive: number;
  falseNegative: number;
}

export interface StoryBucket {
  bucket: string;
  total: number;
  same: number;
  different: number;
  skip: number;
}

export interface LabelEvaluation {
  /** 有效标注数是否达到可信门槛。 */
  enough: boolean;
  message: string;
  minRecommendedLabeled: number;
  labeledEventPairs: number;
  sameCount: number;
  differentCount: number;
  skipCount: number;
  labeledStoryPairs: number;
  /** 阈值 0.50–0.75，步长 0.01。 */
  thresholds: ThresholdMetric[];
  /** 阈值 0.50–0.75，步长 0.05。 */
  coarseThresholds: ThresholdMetric[];
  recommendedThreshold: number | null;
  recommendedF1: number;
  storyPairBuckets: {
    byCommonKeywordCount: StoryBucket[];
    byJaccard: StoryBucket[];
  };
}

interface LabeledRow {
  annotationCase: CaseRow;
  decision: DecisionRow;
}

function loadLabeledRows(): LabeledRow[] {
  return db.select({ annotationCase: annotationCases, decision: annotationDecisions })
    .from(annotationDecisions)
    .innerJoin(annotationCases, eq(annotationDecisions.caseId, annotationCases.id))
    .all();
}

const COMMON_BUCKETS = ["0", "1", "2", "3", "4", "5", "6+"];
const JACCARD_BUCKETS = ["0–0.2", "0.2–0.4", "0.4–0.6", "0.6–0.8", "0.8–1"];

function commonBucket(count: number): string {
  const safe = Math.max(0, Math.floor(count));
  return safe >= 6 ? "6+" : String(safe);
}

function jaccardBucket(value: number): string {
  const v = Math.max(0, Math.min(1, value));
  if (v < 0.2) return "0–0.2";
  if (v < 0.4) return "0.2–0.4";
  if (v < 0.6) return "0.4–0.6";
  if (v < 0.8) return "0.6–0.8";
  return "0.8–1";
}

function bumpBucket(map: Map<string, StoryBucket>, key: string, label: string) {
  const bucket = map.get(key) ?? { bucket: key, total: 0, same: 0, different: 0, skip: 0 };
  bucket.total += 1;
  if (label === "same") bucket.same += 1;
  else if (label === "different") bucket.different += 1;
  else bucket.skip += 1;
  map.set(key, bucket);
}

/**
 * 基于已标注 event_pair 的 similarity 与 same/different 计算各阈值的 precision/recall/F1，
 * 以最大 F1 给出推荐阈值；另对 story_pair 的共同关键词数 / Jaccard 做分桶统计。
 */
export function getLabelEvaluation(): LabelEvaluation {
  const labeled = loadLabeledRows();
  const eventPairs = labeled.filter((row) => row.annotationCase.kind === "event_pair" && row.annotationCase.similarity !== null);
  const usable = eventPairs.filter((row) => row.decision.label === "same" || row.decision.label === "different");
  const sameCount = usable.filter((row) => row.decision.label === "same").length;
  const differentCount = usable.length - sameCount;
  const skipCount = eventPairs.length - usable.length;
  const enough = usable.length >= MIN_RECOMMENDED_LABELED && sameCount > 0 && differentCount > 0;

  const metricAt = (threshold: number): ThresholdMetric => {
    let truePositive = 0;
    let falsePositive = 0;
    let falseNegative = 0;
    for (const row of usable) {
      const predictedSame = (row.annotationCase.similarity ?? 0) >= threshold;
      const actualSame = row.decision.label === "same";
      if (predictedSame && actualSame) truePositive += 1;
      else if (predictedSame && !actualSame) falsePositive += 1;
      else if (!predictedSame && actualSame) falseNegative += 1;
    }
    const precision = truePositive + falsePositive ? truePositive / (truePositive + falsePositive) : 0;
    const recall = truePositive + falseNegative ? truePositive / (truePositive + falseNegative) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return {
      threshold: round(threshold, 2), precision: round(precision), recall: round(recall), f1: round(f1),
      truePositive, falsePositive, falseNegative,
    };
  };

  const thresholds: ThresholdMetric[] = [];
  const coarseThresholds: ThresholdMetric[] = [];
  for (let step = 0; step <= 25; step += 1) {
    const metric = metricAt(0.5 + step * 0.01);
    thresholds.push(metric);
    if (step % 5 === 0) coarseThresholds.push(metric);
  }
  let best: ThresholdMetric | null = null;
  for (const metric of thresholds) if (!best || metric.f1 > best.f1) best = metric;

  const storyPairs = labeled.filter((row) => row.annotationCase.kind === "story_pair");
  const byCommon = new Map<string, StoryBucket>();
  const byJaccard = new Map<string, StoryBucket>();
  for (const row of storyPairs) {
    const context = parseJson<Record<string, unknown>>(row.annotationCase.contextJson, {});
    const commonCount = Number(context.commonKeywordCount ?? parseJson<string[]>(row.annotationCase.commonKeywordsJson, []).length) || 0;
    const jaccard = Number(context.keywordJaccard ?? row.annotationCase.similarity ?? 0) || 0;
    bumpBucket(byCommon, commonBucket(commonCount), row.decision.label);
    bumpBucket(byJaccard, jaccardBucket(jaccard), row.decision.label);
  }
  const emptyBucket = (key: string): StoryBucket => ({ bucket: key, total: 0, same: 0, different: 0, skip: 0 });

  const message = enough
    ? `已收集 ${usable.length} 条有效事件对标注（同一事件 ${sameCount} / 不同事件 ${differentCount}），阈值评估结果可用。`
    : `标注数不足：至少需要 ${MIN_RECOMMENDED_LABELED} 条有效事件对标注（同一事件、不同事件各至少 1 条），当前仅 ${usable.length} 条（同一事件 ${sameCount} / 不同事件 ${differentCount}）。请继续标注后再参考阈值评估。`;

  return {
    enough,
    message,
    minRecommendedLabeled: MIN_RECOMMENDED_LABELED,
    labeledEventPairs: usable.length,
    sameCount,
    differentCount,
    skipCount,
    labeledStoryPairs: storyPairs.length,
    thresholds,
    coarseThresholds,
    recommendedThreshold: enough ? best?.threshold ?? null : null,
    recommendedF1: enough ? best?.f1 ?? 0 : 0,
    storyPairBuckets: {
      byCommonKeywordCount: COMMON_BUCKETS.map((key) => byCommon.get(key) ?? emptyBucket(key)),
      byJaccard: JACCARD_BUCKETS.map((key) => byJaccard.get(key) ?? emptyBucket(key)),
    },
  };
}

// ---- CSV 导出 ----

function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvTime(value: number | null): string {
  return value && Number.isFinite(value) ? new Date(value).toISOString() : "";
}

/** 导出全部已标注案例及其决策为 CSV 字符串（含表头）。 */
export function exportLabelsCsv(): string {
  const rows = db.select({ annotationCase: annotationCases, decision: annotationDecisions })
    .from(annotationDecisions)
    .innerJoin(annotationCases, eq(annotationDecisions.caseId, annotationCases.id))
    .orderBy(desc(annotationDecisions.updatedAt), asc(annotationCases.id))
    .all();
  const header = [
    "case_id", "kind", "left_id", "right_id", "left_title", "right_title",
    "similarity", "common_keywords", "label", "reviewer", "note", "decided_at", "case_created_at",
  ];
  const lines = [header.join(",")];
  for (const { annotationCase, decision } of rows) {
    const cells = [
      annotationCase.id, annotationCase.kind, annotationCase.leftId, annotationCase.rightId ?? "",
      annotationCase.leftTitle, annotationCase.rightTitle ?? "",
      annotationCase.similarity ?? "", parseJson<string[]>(annotationCase.commonKeywordsJson, []).join(" "),
      decision.label, decision.reviewer ?? "", decision.note ?? "",
      csvTime(decision.updatedAt), csvTime(annotationCase.createdAt),
    ];
    lines.push(cells.map(csvCell).join(","));
  }
  return `${lines.join("\r\n")}\r\n`;
}
