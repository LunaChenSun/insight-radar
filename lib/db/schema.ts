import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const sources = sqliteTable("sources", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  adapterKey: text("adapter_key").notNull(),
  type: text("type").notNull(),
  platform: text("platform").notNull(),
  baseUrl: text("base_url").notNull(),
  regionCode: text("region_code").notNull().default("unknown"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  configJson: text("config_json").notNull().default("{}"),
  status: text("status").notNull().default("idle"),
  lastStartedAt: integer("last_started_at"),
  lastSuccessAt: integer("last_success_at"),
  lastItemAt: integer("last_item_at"),
  lastErrorCode: text("last_error_code"),
  lastErrorMessage: text("last_error_message"),
  etag: text("etag"),
  lastModified: text("last_modified"),
  consecutiveFailures: integer("consecutive_failures").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [index("sources_status_idx").on(table.status)]);

export const collectionRuns = sqliteTable("collection_runs", {
  id: text("id").primaryKey(),
  sourceId: text("source_id").notNull().references(() => sources.id, { onDelete: "cascade" }),
  triggerType: text("trigger_type").notNull(),
  startedAt: integer("started_at").notNull(),
  finishedAt: integer("finished_at"),
  status: text("status").notNull(),
  fetchedCount: integer("fetched_count").notNull().default(0),
  insertedCount: integer("inserted_count").notNull().default(0),
  duplicateCount: integer("duplicate_count").notNull().default(0),
  filteredCount: integer("filtered_count").notNull().default(0),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  durationMs: integer("duration_ms"),
}, (table) => [index("runs_source_time_idx").on(table.sourceId, table.startedAt)]);

export const items = sqliteTable("items", {
  id: text("id").primaryKey(),
  sourceId: text("source_id").notNull().references(() => sources.id),
  externalId: text("external_id"),
  url: text("url").notNull(),
  canonicalUrl: text("canonical_url").notNull(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  contentText: text("content_text").notNull().default(""),
  author: text("author"),
  language: text("language").notNull().default("zh-CN"),
  publishedAt: integer("published_at"),
  fetchedAt: integer("fetched_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  timeBasis: text("time_basis").notNull().default("published"),
  platform: text("platform").notNull(),
  regionCode: text("region_code").notNull().default("unknown"),
  contentHash: text("content_hash").notNull(),
  simhash64: text("simhash64").notNull(),
  status: text("status").notNull().default("active"),
  filterReasonJson: text("filter_reason_json"),
  duplicateOfId: text("duplicate_of_id"),
  sourceMetadataJson: text("source_metadata_json").notNull().default("{}"),
  isDemo: integer("is_demo", { mode: "boolean" }).notNull().default(false),
}, (table) => [
  uniqueIndex("items_source_external_idx").on(table.sourceId, table.externalId),
  index("items_url_idx").on(table.canonicalUrl),
  index("items_hash_idx").on(table.contentHash),
  index("items_query_idx").on(table.status, table.platform, table.regionCode, table.publishedAt),
  index("items_fetched_idx").on(table.fetchedAt),
]);

export const sentimentResults = sqliteTable("sentiment_results", {
  itemId: text("item_id").primaryKey().references(() => items.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  score: real("score").notNull(),
  confidence: real("confidence").notNull(),
  algorithmVersion: text("algorithm_version").notNull(),
  evidenceJson: text("evidence_json").notNull().default("[]"),
});

export const topics = sqliteTable("topics", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  includeKeywordsJson: text("include_keywords_json").notNull().default("[]"),
  excludeKeywordsJson: text("exclude_keywords_json").notNull().default("[]"),
  platformsJson: text("platforms_json").notNull().default("[]"),
  regionsJson: text("regions_json").notNull().default("[]"),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const topicItems = sqliteTable("topic_items", {
  topicId: text("topic_id").notNull().references(() => topics.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  matchScore: real("match_score").notNull(),
  matchedKeywordsJson: text("matched_keywords_json").notNull().default("[]"),
  matchExplanationJson: text("match_explanation_json").notNull().default("{}"),
  ruleVersion: text("rule_version").notNull().default("1"),
}, (table) => [uniqueIndex("topic_item_unique").on(table.topicId, table.itemId), index("topic_items_item_idx").on(table.itemId)]);

export const events = sqliteTable("events", {
  id: text("id").primaryKey(),
  representativeItemId: text("representative_item_id"),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  keywordsJson: text("keywords_json").notNull().default("[]"),
  firstSeenAt: integer("first_seen_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  itemCount: integer("item_count").notNull().default(0),
  sourceCount: integer("source_count").notNull().default(0),
  platformCount: integer("platform_count").notNull().default(0),
  heatScore: real("heat_score").notNull().default(0),
  sentimentScore: real("sentiment_score").notNull().default(0),
  sentimentLabel: text("sentiment_label").notNull().default("neutral"),
  positiveCount: integer("positive_count").notNull().default(0),
  neutralCount: integer("neutral_count").notNull().default(0),
  negativeCount: integer("negative_count").notNull().default(0),
  heatExplanationJson: text("heat_explanation_json").notNull().default("{}"),
  clusterVersion: text("cluster_version").notNull().default("1"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [index("events_hot_idx").on(table.heatScore, table.lastSeenAt)]);

export const eventItems = sqliteTable("event_items", {
  eventId: text("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  itemId: text("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  similarity: real("similarity").notNull(),
  isRepresentative: integer("is_representative", { mode: "boolean" }).notNull().default(false),
  clusterExplanationJson: text("cluster_explanation_json").notNull().default("{}"),
}, (table) => [uniqueIndex("event_item_unique").on(table.eventId, table.itemId), uniqueIndex("event_item_item_unique").on(table.itemId), index("event_items_event_idx").on(table.eventId)]);

export const eventMetricsHourly = sqliteTable("event_metrics_hourly", {
  eventId: text("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  bucketStart: integer("bucket_start").notNull(),
  itemCount: integer("item_count").notNull().default(0),
  sourceCount: integer("source_count").notNull().default(0),
  positiveCount: integer("positive_count").notNull().default(0),
  neutralCount: integer("neutral_count").notNull().default(0),
  negativeCount: integer("negative_count").notNull().default(0),
  heatScore: real("heat_score").notNull().default(0),
  dataComplete: integer("data_complete", { mode: "boolean" }).notNull().default(true),
}, (table) => [uniqueIndex("event_metric_unique").on(table.eventId, table.bucketStart), index("metrics_bucket_idx").on(table.bucketStart)]);

/** 议题簇：事件之上的一层语义聚合，独立于事件聚类（不改动 events 表及其阈值）。 */
export const storyClusters = sqliteTable("story_clusters", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  summary: text("summary").notNull().default(""),
  keywordsJson: text("keywords_json").notNull().default("[]"),
  eventCount: integer("event_count").notNull().default(0),
  itemCount: integer("item_count").notNull().default(0),
  sourceCount: integer("source_count").notNull().default(0),
  heatScore: real("heat_score").notNull().default(0),
  firstSeenAt: integer("first_seen_at").notNull(),
  lastSeenAt: integer("last_seen_at").notNull(),
  algorithmVersion: text("algorithm_version").notNull().default("1"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [
  index("story_clusters_hot_idx").on(table.heatScore, table.lastSeenAt),
  index("story_clusters_last_seen_idx").on(table.lastSeenAt),
]);

export const storyClusterEvents = sqliteTable("story_cluster_events", {
  storyId: text("story_id").notNull().references(() => storyClusters.id, { onDelete: "cascade" }),
  eventId: text("event_id").notNull().references(() => events.id, { onDelete: "cascade" }),
  score: real("score").notNull(),
  matchedKeywordsJson: text("matched_keywords_json").notNull().default("[]"),
}, (table) => [
  primaryKey({ columns: [table.storyId, table.eventId] }),
  index("story_cluster_events_event_idx").on(table.eventId),
]);

export const alertRules = sqliteTable("alert_rules", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  type: text("type").notNull(),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  configJson: text("config_json").notNull().default("{}"),
  cooldownMinutes: integer("cooldown_minutes").notNull().default(60),
  webhookEnabled: integer("webhook_enabled", { mode: "boolean" }).notNull().default(false),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const alerts = sqliteTable("alerts", {
  id: text("id").primaryKey(),
  ruleId: text("rule_id").references(() => alertRules.id),
  eventId: text("event_id").references(() => events.id, { onDelete: "cascade" }),
  type: text("type").notNull(),
  severity: text("severity").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull().default("new"),
  triggeredAt: integer("triggered_at").notNull(),
  acknowledgedAt: integer("acknowledged_at"),
  dedupeKey: text("dedupe_key").notNull(),
  explanationJson: text("explanation_json").notNull().default("{}"),
}, (table) => [uniqueIndex("alerts_dedupe_unique").on(table.dedupeKey), index("alerts_time_idx").on(table.triggeredAt, table.status)]);

export const notificationDeliveries = sqliteTable("notification_deliveries", {
  id: text("id").primaryKey(),
  alertId: text("alert_id").notNull().references(() => alerts.id, { onDelete: "cascade" }),
  channel: text("channel").notNull(),
  status: text("status").notNull(),
  attemptCount: integer("attempt_count").notNull().default(0),
  lastError: text("last_error"),
  deliveredAt: integer("delivered_at"),
  createdAt: integer("created_at").notNull(),
});

export const realtimeEvents = sqliteTable("realtime_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  eventType: text("event_type").notNull(),
  payloadJson: text("payload_json").notNull(),
  createdAt: integer("created_at").notNull(),
}, (table) => [index("realtime_created_idx").on(table.createdAt)]);

/** 人工标注案例：覆盖事件对 / 议题对 / 情感 / 预警四类待评估样本。 */
export const annotationCases = sqliteTable("annotation_cases", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  leftId: text("left_id").notNull(),
  rightId: text("right_id"),
  leftTitle: text("left_title").notNull(),
  rightTitle: text("right_title"),
  similarity: real("similarity"),
  commonKeywordsJson: text("common_keywords_json"),
  contextJson: text("context_json"),
  source: text("source").notNull(),
  status: text("status").notNull().default("pending"),
  createdAt: integer("created_at").notNull(),
}, (table) => [
  index("annotation_cases_kind_status_source_idx").on(table.kind, table.status, table.source),
]);

/** 标注决策：一个案例对应一条决策，caseId 唯一。 */
export const annotationDecisions = sqliteTable("annotation_decisions", {
  id: text("id").primaryKey(),
  caseId: text("case_id").notNull(),
  label: text("label").notNull(),
  reviewer: text("reviewer").default("local"),
  note: text("note"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [uniqueIndex("annotation_decisions_case_unique").on(table.caseId)]);

/** 预警复核结论：一条预警对应一条复核，alertId 唯一。 */
export const alertReviews = sqliteTable("alert_reviews", {
  id: text("id").primaryKey(),
  alertId: text("alert_id").notNull(),
  verdict: text("verdict").notNull(),
  conclusion: text("conclusion").notNull().default(""),
  reviewer: text("reviewer").default("local"),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [uniqueIndex("alert_reviews_alert_unique").on(table.alertId)]);

/** 保存的视图：按页面 scope + 名称唯一，filtersJson 存筛选条件。 */
export const savedViews = sqliteTable("saved_views", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  scope: text("scope").notNull(),
  filtersJson: text("filters_json").notNull(),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
}, (table) => [uniqueIndex("saved_views_scope_name_unique").on(table.scope, table.name)]);

export type Source = typeof sources.$inferSelect;
export type Item = typeof items.$inferSelect;
export type Event = typeof events.$inferSelect;
export type Topic = typeof topics.$inferSelect;
export type Alert = typeof alerts.$inferSelect;
export type AlertRule = typeof alertRules.$inferSelect;
