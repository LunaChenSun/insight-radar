CREATE TABLE `alert_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`alert_id` text NOT NULL,
	`verdict` text NOT NULL,
	`conclusion` text DEFAULT '' NOT NULL,
	`reviewer` text DEFAULT 'local',
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `alert_reviews_alert_unique` ON `alert_reviews` (`alert_id`);--> statement-breakpoint
CREATE TABLE `annotation_cases` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`left_id` text NOT NULL,
	`right_id` text,
	`left_title` text NOT NULL,
	`right_title` text,
	`similarity` real,
	`common_keywords_json` text,
	`context_json` text,
	`source` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `annotation_cases_kind_status_source_idx` ON `annotation_cases` (`kind`,`status`,`source`);--> statement-breakpoint
CREATE TABLE `annotation_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`case_id` text NOT NULL,
	`label` text NOT NULL,
	`reviewer` text DEFAULT 'local',
	`note` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `annotation_decisions_case_unique` ON `annotation_decisions` (`case_id`);--> statement-breakpoint
CREATE TABLE `saved_views` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`scope` text NOT NULL,
	`filters_json` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `saved_views_scope_name_unique` ON `saved_views` (`scope`,`name`);