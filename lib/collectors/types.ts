import type { Source } from "@/lib/db/schema";

export interface SourceConfig {
  id: string;
  name: string;
  adapter: string;
  type: "rss" | "html" | "official_api";
  url: string;
  platform: string;
  region?: string;
  enabled: boolean;
  intervalMinutes?: number;
  requestTimeoutMs?: number;
  maxResponseBytes?: number;
  requiredEnv?: string[];
  selectors?: {
    item: string;
    title: string;
    link: string;
    summary?: string;
    content?: string;
    time?: string;
  };
  maxArticles?: number;
  /** 独立信源组：同一媒体集团的各频道归并到同一组，热度按组统计来源广度。缺省回退为来源 id。 */
  publisherGroup?: string;
  /** 栏目分类，如 综合新闻 / 财经 / 国际 / 科技 / 政策公告 等。缺省为「综合新闻」。 */
  category?: string;
  /** 来源权重 0.5–1.5，仅用于热度的温和加权；缺省为 1.0（等价于不加权）。 */
  sourceWeight?: number;
}

export interface CollectedItem {
  externalId?: string;
  url: string;
  title: string;
  summary?: string;
  contentText?: string;
  author?: string;
  publishedAt?: number;
  language?: string;
  metadata?: Record<string, unknown>;
}

export interface CollectResult {
  items: CollectedItem[];
  etag?: string;
  lastModified?: string;
  notModified?: boolean;
}

export interface Collector {
  collect(source: Source, config: SourceConfig): Promise<CollectResult>;
}

export class SourceNotConfiguredError extends Error {
  code = "NOT_CONFIGURED";
  constructor(message = "官方接口未配置授权参数") { super(message); }
}
