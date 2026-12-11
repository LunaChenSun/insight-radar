import type {
  DataStatus, EventListItem, FilterParams, ItemListData, ItemListItem, NamedCount, SentimentLabel,
  SentimentStats, SourceCount, SourceStats, StatsData, StatsOverview, TrendPoint,
} from "@/lib/types";

export type {
  DataStatus, EventListItem, FilterParams, ItemListData, ItemListItem, NamedCount, SentimentLabel,
  SentimentStats, SourceCount, SourceStats, StatsData, StatsOverview, TrendPoint,
};

export interface ApiEnvelope<T> {
  data: T;
  asOf: number;
}

export interface HotEventData {
  items: EventListItem[];
  total: number;
  nextCursor: string | null;
  dataStatus: DataStatus;
}

export interface Topic {
  id: string;
  name: string;
  description: string;
  includeKeywords: string[];
  excludeKeywords: string[];
  platforms: string[];
  regions: string[];
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface FilterMeta {
  platforms: string[];
  regions: string[];
  topics: Topic[];
  sources: Array<{ id: string; name: string; platform: string; status: string; enabled: boolean; stale: boolean }>;
}

export interface AlertItem {
  id: string;
  ruleId: string | null;
  eventId: string | null;
  type: string;
  severity: string;
  title: string;
  status: "new" | "acknowledged";
  triggeredAt: number;
  acknowledgedAt: number | null;
  eventTitle: string | null;
  ruleName: string | null;
  explanation: Record<string, unknown>;
}

export interface AlertListData {
  items: AlertItem[];
  total: number;
  nextCursor?: string | null;
  hasMore?: boolean;
}

export interface AlertRule {
  id: string;
  name: string;
  type: "heat_spike" | "major_negative";
  enabled: boolean;
  config: Record<string, number>;
  cooldownMinutes: number;
  webhookEnabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface HeatExplanation {
  score?: number;
  itemScore?: number;
  sourceScore?: number;
  platformScore?: number;
  timeScore?: number;
  itemCount60m?: number;
  sourceCount6h?: number;
  platformCount24h?: number;
  itemCount24h?: number;
  explanation?: string[];
  [key: string]: unknown;
}

export interface EventTrendPoint {
  time: number;
  bucketStart: number;
  itemCount: number;
  sourceCount: number;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  heatScore: number;
  dataComplete: boolean;
}

export interface SentimentResult {
  itemId: string;
  label: SentimentLabel;
  score: number;
  confidence: number;
  algorithmVersion: string;
}

/** 事件条目白名单 DTO：只含前端所需字段，隐藏 contentHash/simhash64/filterReasonJson 等内部列。 */
export interface EventItem {
  id: string;
  sourceId: string;
  sourceName: string;
  url: string;
  canonicalUrl: string;
  title: string;
  summary: string;
  contentText: string;
  author: string | null;
  publishedAt: number | null;
  fetchedAt: number;
  platform: string;
  regionCode: string;
  sentiment: SentimentResult | null;
  sentimentEvidence: unknown[];
  clusterExplanation: Record<string, unknown>;
}

/** 事件详情白名单 DTO：不再展开数据库行，避免暴露 keywordsJson/heatExplanationJson 等内部列。 */
export interface EventDetail {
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
  representativeItemId: string | null;
  clusterVersion: string;
  createdAt: number;
  updatedAt: number;
  heatExplanation: HeatExplanation;
  items: EventItem[];
  trend: EventTrendPoint[];
  sourceDistribution: SourceCount[];
  dataStatus: DataStatus;
}

/** getSourceList 返回的来源配置白名单 DTO：只含可公开展示的字段，不含任何凭据。 */
export interface SourceConfigDto {
  intervalMinutes?: number;
  publisherGroup?: string;
  category?: string;
  sourceWeight?: number;
  requiredEnv?: string[];
  [key: string]: unknown;
}

export interface Source {
  id: string;
  name: string;
  adapterKey: string;
  type: string;
  platform: string;
  baseUrl: string;
  regionCode: string;
  enabled: boolean;
  config: SourceConfigDto;
  status: string;
  lastStartedAt: number | null;
  lastSuccessAt: number | null;
  lastItemAt: number | null;
  lastErrorCode: string | null;
  lastErrorMessage: string | null;
  consecutiveFailures: number;
  stale: boolean;
}

export interface CollectionRun {
  id: string;
  sourceId: string;
  sourceName: string;
  triggerType: string;
  startedAt: number;
  finishedAt: number | null;
  status: string;
  fetchedCount: number;
  insertedCount: number;
  duplicateCount: number;
  filteredCount: number;
  errorCode: string | null;
  errorMessage: string | null;
  durationMs: number | null;
}

export interface SchedulerStatus {
  running?: boolean;
  enabled?: boolean;
  collectEnabled?: boolean;
  alertScanEnabled?: boolean;
  lastRunAt?: number;
  nextRunAt?: number;
  [key: string]: unknown;
}

export interface JobsData {
  scheduler: SchedulerStatus;
  runs: CollectionRun[];
}

export interface HealthData {
  status: string;
  database: string;
  dataStatus: DataStatus;
  scheduler: SchedulerStatus;
  timestamp: number;
}

export interface TopicInput {
  name: string;
  description: string;
  includeKeywords: string[];
  excludeKeywords: string[];
  platforms: string[];
  regions: string[];
  enabled: boolean;
}

export interface TopicPreviewItem {
  item: {
    id: string;
    title: string;
    summary: string;
    platform: string;
    publishedAt: number | null;
    fetchedAt: number;
  };
  result: {
    matched: boolean;
    score: number;
    matchedKeywords: string[];
    excludedKeywords: string[];
    explanation: { reasons?: string[]; [key: string]: unknown };
  };
}

export interface TopicPreview {
  matches: TopicPreviewItem[];
  excluded: TopicPreviewItem[];
  scanned: number;
}

export interface DashboardFilters extends FilterParams {
  range: "24h" | "7d" | "30d" | "custom";
}
