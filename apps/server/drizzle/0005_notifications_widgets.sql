CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`sent_at` integer NOT NULL,
	`entry_count` integer NOT NULL,
	`reasons` text NOT NULL,
	`title` text NOT NULL,
	`ok` integer NOT NULL,
	`error` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_user_time_idx` ON `notifications` (`user_id`,`sent_at`);--> statement-breakpoint
CREATE TABLE `widgets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`filter_type` text DEFAULT 'all' NOT NULL,
	`filter_id` integer,
	`label` text NOT NULL,
	`size` text DEFAULT 'small' NOT NULL,
	`background_color` text NOT NULL,
	`text_color` text NOT NULL,
	`accent_color` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `widgets_user_idx` ON `widgets` (`user_id`);--> statement-breakpoint
ALTER TABLE `entries` ADD `notified_at` integer;--> statement-breakpoint
ALTER TABLE `settings` ADD `pushover_user_key` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `pushover_app_token` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `notify_keywords` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `notify_ai_enabled` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `notify_ai_threshold` integer DEFAULT 80 NOT NULL;