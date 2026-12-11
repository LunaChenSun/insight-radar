CREATE TABLE `story_cluster_events` (
	`story_id` text NOT NULL,
	`event_id` text NOT NULL,
	`score` real NOT NULL,
	`matched_keywords_json` text DEFAULT '[]' NOT NULL,
	PRIMARY KEY(`story_id`, `event_id`),
	FOREIGN KEY (`story_id`) REFERENCES `story_clusters`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `events`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `story_cluster_events_event_idx` ON `story_cluster_events` (`event_id`);--> statement-breakpoint
CREATE TABLE `story_clusters` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`keywords_json` text DEFAULT '[]' NOT NULL,
	`event_count` integer DEFAULT 0 NOT NULL,
	`item_count` integer DEFAULT 0 NOT NULL,
	`source_count` integer DEFAULT 0 NOT NULL,
	`heat_score` real DEFAULT 0 NOT NULL,
	`first_seen_at` integer NOT NULL,
	`last_seen_at` integer NOT NULL,
	`algorithm_version` text DEFAULT '1' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `story_clusters_hot_idx` ON `story_clusters` (`heat_score`,`last_seen_at`);--> statement-breakpoint
CREATE INDEX `story_clusters_last_seen_idx` ON `story_clusters` (`last_seen_at`);