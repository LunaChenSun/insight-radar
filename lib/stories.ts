import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { eventItems, events, items, storyClusterEvents, storyClusters } from "@/lib/db/schema";
import { buildTextFeatures, DEFAULT_STOPWORDS, extractKeywords } from "@/lib/pipeline/tokenize";
import { getDataStatus } from "@/lib/queries";
import { parseJson } from "@/lib/utils";
import type { DataStatus } from "@/lib/types";

/** 议题簇列表中的单个事件（轻量视图，供页面链接到 /events/:id）。 */
export interface StoryClusterEvent {
  eventId: string;
  title: string;
  heatScore: number;
  firstSeenAt: number;
  lastSeenAt: number;
  /** 事件与其所属簇的关键词 Jaccard 相似度；簇的种子事件记为 1。 */
  score: number;
  matchedKeywords: string[];
}

/** 一个议题簇：若干事件在语义上的聚合结果。 */
export interface StoryCluster {
  id: string;
  title: string;
  summary: string;
  keywords: string[];
  eventCount: number;
  itemCount: number;
  sourceCount: number;
  heatScore: number;
  firstSeenAt: number;
  lastSeenAt: number;
  algorithmVersion: string;
  events: StoryClusterEvent[];
}

export interface StoryClusterListData {
  items: StoryCluster[];
  total: number;
  dataStatus: DataStatus;
}

export interface RebuildStoryClustersResult {
  /** 参与本次聚类的近 7 天事件数。 */
  processedEvents: number;
  clusterCount: number;
  multiEventClusterCount: number;
  singleEventClusterCount: number;
  linkedEventCount: number;
  durationMs: number;
}

/** 议题聚合的关键阈值；独立于事件聚类（不改动 0.68 事件聚类阈值与 events 表）。 */
export const STORY_CLUSTER_CONFIG = {
  recentWindowDays: 7,
  minCommonKeywords: 2,
  minKeywordJaccard: 0.38,
  maxKeywordsPerEvent: 12,
  clusterKeywordLimit: 10,
  algorithmVersion: "story-keyword-v1",
} as const;

const DAY = 24 * 3_600_000;

type EventRow = typeof events.$inferSelect;
type ItemRow = typeof items.$inferSelect;

interface EventCandidate {
  id: string;
  title: string;
  summary: string;
  heatScore: number;
  keywords: string[];
  firstSeenAt: number;
  lastSeenAt: number;
  itemCount: number;
  sourceIds: Set<string>;
}

interface ClusterMember {
  candidate: EventCandidate;
  score: number;
  matchedKeywords: string[];
}

interface ClusterGroup {
  /** 以簇内首个（热度最高）事件的关键词作为比较基准，避免簇膨胀。 */
  anchor: Set<string>;
  members: ClusterMember[];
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

/** 事件特征 = 已存关键词 + buildTextFeatures(标题/摘要) + extractKeywords(组合文本)。 */
function buildCandidate(event: EventRow, activeItems: ItemRow[]): EventCandidate {
  const stored = parseJson<string[]>(event.keywordsJson, []);
  const content = `${event.summary}\n${stored.join(" ")}`;
  const features = buildTextFeatures(event.title, content, { keywordLimit: STORY_CLUSTER_CONFIG.maxKeywordsPerEvent });
  const extra = extractKeywords(`${event.title}\n${content}`, STORY_CLUSTER_CONFIG.maxKeywordsPerEvent);
  const keywords = normalizeKeywords([...stored, ...features.keywords, ...extra])
    .slice(0, STORY_CLUSTER_CONFIG.maxKeywordsPerEvent);
  const timestamps = activeItems.map((item) => item.publishedAt ?? item.fetchedAt);
  return {
    id: event.id,
    title: event.title,
    summary: event.summary,
    heatScore: event.heatScore,
    keywords,
    firstSeenAt: timestamps.length ? Math.min(...timestamps) : event.firstSeenAt,
    lastSeenAt: timestamps.length ? Math.max(...timestamps) : event.lastSeenAt,
    itemCount: activeItems.length,
    sourceIds: new Set(activeItems.map((item) => item.sourceId)),
  };
}

/**
 * 重建全部议题簇（事件之上的一层语义聚合）。
 *
 * - 数据源：关联了 active items 的事件，仅对「最近 7 天内」的事件做轻量单遍聚类；
 *   7 天窗口同时充当合并的时间约束，避免把不同时期的事件混为一谈。
 * - 合并条件：两事件关键词「共同关键词数 ≥ 2」或「关键词 Jaccard ≥ 0.38」，
 *   命中其一即合并到最佳簇；同一事件只加入一个簇；无法合并的事件单独成簇。
 * - 簇标题取簇内 heatScore 最高事件的标题；簇关键词按簇内事件关键词词频取前 10。
 * - heatScore 采用「簇内事件 heatScore 之和」而非最大值：议题是事件的累加语义层，
 *   求和能让多事件议题在页面排序中体现累计热度；事件自身的 heatScore 计算与
 *   0.68 事件聚类阈值完全不受影响，本层只读 events/items、只写两张 story 表。
 * - 幂等 / 可重复执行：每次先清空 story_cluster_events、story_clusters，再在单个事务内
 *   全量重建；簇 ID 由成员事件 ID 确定性哈希得到，相同输入产生相同结果。
 * - score 为事件与所属簇锚点关键词的 Jaccard 相似度，簇种子事件记为 1；
 *   matchedKeywords 为该事件命中的共同关键词。
 */
export function rebuildStoryClusters(): RebuildStoryClustersResult {
  const started = Date.now();
  const cutoff = Date.now() - STORY_CLUSTER_CONFIG.recentWindowDays * DAY;

  const rows = db.select({ event: events, item: items })
    .from(eventItems)
    .innerJoin(events, eq(eventItems.eventId, events.id))
    .innerJoin(items, eq(eventItems.itemId, items.id))
    .where(eq(items.status, "active"))
    .all();

  const grouped = new Map<string, { event: EventRow; items: ItemRow[] }>();
  for (const row of rows) {
    const group = grouped.get(row.event.id) ?? { event: row.event, items: [] };
    group.items.push(row.item);
    grouped.set(row.event.id, group);
  }

  const candidates: EventCandidate[] = [...grouped.values()]
    .map(({ event, items: activeItems }) => buildCandidate(event, activeItems))
    .filter((candidate) => candidate.lastSeenAt >= cutoff)
    .sort((a, b) => b.heatScore - a.heatScore || b.lastSeenAt - a.lastSeenAt || a.id.localeCompare(b.id));

  // 单遍聚类：按热度降序依次处理，每个事件只归属一个簇（新建或并入）。
  const clusters: ClusterGroup[] = [];
  for (const candidate of candidates) {
    let best: { group: ClusterGroup; common: string[]; jaccard: number } | null = null;
    for (const group of clusters) {
      const common = candidate.keywords.filter((keyword) => group.anchor.has(keyword));
      if (common.length === 0) continue;
      const unionSize = new Set([...candidate.keywords, ...group.anchor]).size;
      const jaccard = unionSize ? common.length / unionSize : 0;
      if (common.length < STORY_CLUSTER_CONFIG.minCommonKeywords && jaccard < STORY_CLUSTER_CONFIG.minKeywordJaccard) continue;
      if (!best || common.length > best.common.length || (common.length === best.common.length && jaccard > best.jaccard)) {
        best = { group, common, jaccard };
      }
    }
    if (best) {
      best.group.members.push({ candidate, score: best.jaccard, matchedKeywords: best.common });
    } else {
      clusters.push({
        anchor: new Set(candidate.keywords),
        members: [{ candidate, score: 1, matchedKeywords: candidate.keywords.slice() }],
      });
    }
  }

  const timestamp = Date.now();
  const clusterRows: Array<typeof storyClusters.$inferInsert> = [];
  const linkRows: Array<typeof storyClusterEvents.$inferInsert> = [];

  for (const group of clusters) {
    const members = group.members;
    const id = `story-${createHash("sha256").update(members.map((member) => member.candidate.id).sort().join("|")).digest("hex").slice(0, 20)}`;
    const hottest = members.reduce((top, member) => member.candidate.heatScore > top.candidate.heatScore ? member : top);
    const frequencies = new Map<string, number>();
    for (const member of members) {
      for (const keyword of member.candidate.keywords) frequencies.set(keyword, (frequencies.get(keyword) ?? 0) + 1);
    }
    const keywords = [...frequencies.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-CN"))
      .slice(0, STORY_CLUSTER_CONFIG.clusterKeywordLimit)
      .map(([keyword]) => keyword);
    const sourceIds = new Set<string>();
    for (const member of members) {
      for (const sourceId of member.candidate.sourceIds) sourceIds.add(sourceId);
    }

    clusterRows.push({
      id,
      title: hottest.candidate.title,
      summary: hottest.candidate.summary,
      keywordsJson: JSON.stringify(keywords),
      eventCount: members.length,
      itemCount: members.reduce((sum, member) => sum + member.candidate.itemCount, 0),
      sourceCount: sourceIds.size,
      // heatScore = 簇内事件 heatScore 之和（见函数注释）。
      heatScore: members.reduce((sum, member) => sum + member.candidate.heatScore, 0),
      firstSeenAt: Math.min(...members.map((member) => member.candidate.firstSeenAt)),
      lastSeenAt: Math.max(...members.map((member) => member.candidate.lastSeenAt)),
      algorithmVersion: STORY_CLUSTER_CONFIG.algorithmVersion,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    for (const member of members) {
      linkRows.push({
        storyId: id,
        eventId: member.candidate.id,
        score: member.score,
        matchedKeywordsJson: JSON.stringify(member.matchedKeywords),
      });
    }
  }

  // 先删子表再删父表，随后全量写入；整个过程在一个事务内完成。
  db.transaction((tx) => {
    tx.delete(storyClusterEvents).run();
    tx.delete(storyClusters).run();
    for (const row of clusterRows) tx.insert(storyClusters).values(row).run();
    for (const row of linkRows) tx.insert(storyClusterEvents).values(row).run();
  });

  return {
    processedEvents: candidates.length,
    clusterCount: clusters.length,
    multiEventClusterCount: clusters.filter((group) => group.members.length > 1).length,
    singleEventClusterCount: clusters.filter((group) => group.members.length === 1).length,
    linkedEventCount: linkRows.length,
    durationMs: Date.now() - started,
  };
}

/** 读取已重建的议题簇列表；页面排序时多事件簇优先，其次按累计热度、最近时间降序。 */
export function getStoryClusterList(): StoryClusterListData {
  const clusterRows = db.select().from(storyClusters).all();
  const linkRows = db.select({ link: storyClusterEvents, event: events })
    .from(storyClusterEvents)
    .innerJoin(events, eq(storyClusterEvents.eventId, events.id))
    .all();

  const linksByStory = new Map<string, StoryClusterEvent[]>();
  for (const { link, event } of linkRows) {
    const list = linksByStory.get(link.storyId) ?? [];
    list.push({
      eventId: event.id,
      title: event.title,
      heatScore: event.heatScore,
      firstSeenAt: event.firstSeenAt,
      lastSeenAt: event.lastSeenAt,
      score: link.score,
      matchedKeywords: parseJson<string[]>(link.matchedKeywordsJson, []),
    });
    linksByStory.set(link.storyId, list);
  }

  const list: StoryCluster[] = clusterRows.map((row) => {
    const clusterEvents = (linksByStory.get(row.id) ?? [])
      .sort((a, b) => b.heatScore - a.heatScore || a.eventId.localeCompare(b.eventId));
    return {
      id: row.id,
      title: row.title,
      summary: row.summary,
      keywords: parseJson<string[]>(row.keywordsJson, []),
      eventCount: row.eventCount,
      itemCount: row.itemCount,
      sourceCount: row.sourceCount,
      heatScore: row.heatScore,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
      algorithmVersion: row.algorithmVersion,
      events: clusterEvents,
    };
  });

  list.sort((a, b) => Number(b.eventCount > 1) - Number(a.eventCount > 1)
    || b.heatScore - a.heatScore
    || b.lastSeenAt - a.lastSeenAt
    || a.id.localeCompare(b.id));

  return { items: list, total: list.length, dataStatus: getDataStatus() };
}
