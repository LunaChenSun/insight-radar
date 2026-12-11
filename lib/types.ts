export type SentimentLabel = "positive" | "neutral" | "negative";
export type DataStatus = "healthy" | "stale" | "partial" | "empty" | "demo";

export interface FilterParams {
  from?: number;
  to?: number;
  platform?: string;
  sourceId?: string;
  region?: string;
  topicId?: string;
  keyword?: string;
  sentiment?: SentimentLabel;
  itemSentiment?: SentimentLabel;
  minHeat?: number;
  maxHeat?: number;
  sort?: "heat" | "latest" | "published";
  cursor?: string;
  limit?: number;
}

export interface ItemListItem {
  id: string;
  title: string;
  summary: string;
  url: string;
  canonicalUrl: string;
  sourceId: string;
  sourceName: string;
  eventId: string;
  eventTitle: string;
  platform: string;
  regionCode: string;
  regionName: string;
  publishedAt: number | null;
  fetchedAt: number;
  sentimentLabel: SentimentLabel;
  sentimentScore: number;
}

export interface ItemListData {
  items: ItemListItem[];
  total: number;
  nextCursor: string | null;
  hasMore: boolean;
  dataStatus: DataStatus;
}

export interface EventListItem {
  id: string;
  title: string;
  summary: string;
  keywords: string[];
  firstSeenAt: number;
  lastSeenAt: number;
  itemCount: number;
  sourceCount: number;
  platformCount: number;
  heatScore: number;
  sentimentLabel: SentimentLabel;
  sentimentScore: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  platforms: string[];
  regions: string[];
  status: "active" | "stale";
}

export interface TrendPoint {
  time: number;
  total: number;
  positive: number;
  neutral: number;
  negative: number;
}

export type SentimentStats = Record<SentimentLabel, number>;
export interface NamedCount { name: string; count: number }
export interface SourceCount extends NamedCount { platform: string }
export interface SourceStats { platforms: NamedCount[]; sources: SourceCount[] }

/**
 * 统计总览：activeSourceCount 是「配置健康来源数」（全局配置口径），
 * filteredSourceCount 是「当前筛选行涉及的独立来源数」（筛选范围口径），两者不可混用。
 */
export interface StatsOverview {
  eventCount: number;
  itemCount: number;
  negativeRatio: number;
  activeSourceCount: number;
  filteredSourceCount: number;
  alertCount: number;
}

/** 一次请求返回全部统计数据的出口 DTO，供 /api/v1/stats 使用。 */
export interface StatsData {
  trend: TrendPoint[];
  sentiment: SentimentStats;
  sources: SourceStats;
  overview: StatsOverview;
  dataStatus: DataStatus;
}
