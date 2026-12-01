CREATE TABLE `entry_tombstones` (
	`feed_id` integer NOT NULL,
	`dedup_hash` text NOT NULL,
	`deleted_at` integer NOT NULL,
	PRIMARY KEY(`feed_id`, `dedup_hash`),
	FOREIGN KEY (`feed_id`) REFERENCES `feeds`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`source_hash` text NOT NULL,
	`source_url` text NOT NULL,
	`file_name` text NOT NULL,
	`content_type` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`bytes` integer NOT NULL,
	`fetched_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `images_user_kind_source_unique` ON `images` (`user_id`,`kind`,`source_hash`);--> statement-breakpoint
CREATE INDEX `images_kind_time_idx` ON `images` (`kind`,`fetched_at`);--> statement-breakpoint
ALTER TABLE `entries` ADD `image_id` integer REFERENCES images(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `entries` ADD `content_html` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `content_markdown` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `content_text` text;--> statement-breakpoint
ALTER TABLE `entries` ADD `fulltext_status` text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `entries` ADD `read_later_at` integer;--> statement-breakpoint
CREATE INDEX `entries_fulltext_idx` ON `entries` (`fulltext_status`);--> statement-breakpoint
CREATE INDEX `entries_retention_idx` ON `entries` (`user_id`,`read_later`,`fetched_at`);--> statement-breakpoint
ALTER TABLE `feeds` ADD `icon_image_id` integer REFERENCES images(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `feeds` ADD `icon_checked_at` integer;