CREATE TABLE `alert_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`cooldown_minutes` integer DEFAULT 60 NOT NULL,
	`webhook_enabled` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`rule_id` text,
	`event_id` text,
	`type` text NOT NULL,
	`severity` text NOT NULL,
	`title` text NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`triggered_at` integer NOT NULL,
	`acknowledged_at` integer,
	`dedupe_key` text NOT NULL,
	`explanation_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`rule_id`) REFERENCES `alert_rules`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alerts_dedupe_unique` ON `alerts` (`dedupe_key`);--> statement-breakpoint
CREATE INDEX `alerts_time_idx` ON `alerts` (`triggered_at`,`status`);--> statement-breakpoint
CREATE TABLE `collection_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`trigger_type` text NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`status` text NOT NULL,
	`fetched_count` integer DEFAULT 0 NOT NULL,
	`inserted_count` integer DEFAULT 0 NOT NULL,
	`duplicate_count` integer DEFAULT 0 NOT NULL,
	`filtered_count` integer DEFAULT 0 NOT NULL,
	`error_code` text,
	`error_message` text,
	`duration_ms` integer,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `runs_source_time_idx` ON `collection_runs` (`source_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `event_items` (
	`event_id` text NOT NULL,
	`item_id` text NOT NULL,
	`similarity` real NOT NULL,
	`is_representative` integer DEFAULT false NOT NULL,
	`cluster_explanation_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_item_unique` ON `event_items` (`event_id`,`item_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `event_item_item_unique` ON `event_items` (`item_id`);--> statement-breakpoint
CREATE INDEX `event_items_event_idx` ON `event_items` (`event_id`);--> statement-breakpoint
CREATE TABLE `event_metrics_hourly` (
	`event_id` text NOT NULL,
	`bucket_start` integer NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`source_count` integer DEFAULT 0 NOT NULL,
	`positive_count` integer DEFAULT 0 NOT NULL,
	`neutral_count` integer DEFAULT 0 NOT NULL,
	`negative_count` integer DEFAULT 0 NOT NULL,
	`heat_score` real DEFAULT 0 NOT NULL,
	`data_complete` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `event_metric_unique` ON `event_metrics_hourly` (`event_id`,`bucket_start`);--> statement-breakpoint
CREATE INDEX `metrics_bucket_idx` ON `event_metrics_hourly` (`bucket_start`);--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`representative_item_id` text,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`keywords_json` text DEFAULT '[]' NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`source_count` integer DEFAULT 0 NOT NULL,
	`platform_count` integer DEFAULT 0 NOT NULL,
	`heat_score` real DEFAULT 0 NOT NULL,
	`sentiment_score` real DEFAULT 0 NOT NULL,
	`sentiment_label` text DEFAULT 'neutral' NOT NULL,
	`positive_count` integer DEFAULT 0 NOT NULL,
	`neutral_count` integer DEFAULT 0 NOT NULL,
	`negative_count` integer DEFAULT 0 NOT NULL,
	`heat_explanation_json` text DEFAULT '{}' NOT NULL,
	`cluster_version` text DEFAULT '1' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `events_hot_idx` ON `events` (`heat_score`,`last_seen_at`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`external_id` text,
	`url` text NOT NULL,
	`canonical_url` text NOT NULL,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`content_text` text DEFAULT '' NOT NULL,
	`author` text,
	`language` text DEFAULT 'zh-CN' NOT NULL,
	`published_at` integer,
	`fetched_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`time_basis` text DEFAULT 'published' NOT NULL,
	`platform` text NOT NULL,
	`region_code` text DEFAULT 'unknown' NOT NULL,
	`content_hash` text NOT NULL,
	`simhash64` text NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`filter_reason_json` text,
	`duplicate_of_id` text,
	`source_metadata_json` text DEFAULT '{}' NOT NULL,
	`is_demo` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`source_id`) REFERENCES `sources`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_source_external_idx` ON `items` (`source_id`,`external_id`);--> statement-breakpoint
CREATE INDEX `items_url_idx` ON `items` (`canonical_url`);--> statement-breakpoint
CREATE INDEX `items_hash_idx` ON `items` (`content_hash`);--> statement-breakpoint
CREATE INDEX `items_query_idx` ON `items` (`status`,`platform`,`region_code`,`published_at`);--> statement-breakpoint
CREATE INDEX `items_fetched_idx` ON `items` (`fetched_at`);--> statement-breakpoint
CREATE TABLE `notification_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`alert_id` text NOT NULL,
	`channel` text NOT NULL,
	`status` text NOT NULL,
	`attempt_count` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`delivered_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`alert_id`) REFERENCES `alerts`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `realtime_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_type` text NOT NULL,
	`payload_json` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `realtime_created_idx` ON `realtime_events` (`created_at`);--> statement-breakpoint
CREATE TABLE `sentiment_results` (
	`item_id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`score` real NOT NULL,
	`confidence` real NOT NULL,
	`algorithm_version` text NOT NULL,
	`evidence_json` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`adapter_key` text NOT NULL,
	`type` text NOT NULL,
	`platform` text NOT NULL,
	`base_url` text NOT NULL,
	`region_code` text DEFAULT 'unknown' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'idle' NOT NULL,
	`last_started_at` integer,
	`last_success_at` integer,
	`last_item_at` integer,
	`last_error_code` text,
	`last_error_message` text,
	`etag` text,
	`last_modified` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `sources_status_idx` ON `sources` (`status`);--> statement-breakpoint
CREATE TABLE `topic_items` (
	`topic_id` text NOT NULL,
	`item_id` text NOT NULL,
	`match_score` real NOT NULL,
	`matched_keywords_json` text DEFAULT '[]' NOT NULL,
	`match_explanation_json` text DEFAULT '{}' NOT NULL,
	`rule_version` text DEFAULT '1' NOT NULL,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `topic_item_unique` ON `topic_items` (`topic_id`,`item_id`);--> statement-breakpoint
CREATE INDEX `topic_items_item_idx` ON `topic_items` (`item_id`);--> statement-breakpoint
CREATE TABLE `topics` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`include_keywords_json` text DEFAULT '[]' NOT NULL,
	`exclude_keywords_json` text DEFAULT '[]' NOT NULL,
	`platforms_json` text DEFAULT '[]' NOT NULL,
	`regions_json` text DEFAULT '[]' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
