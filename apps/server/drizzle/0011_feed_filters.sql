ALTER TABLE `entries` ADD `filtered` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `entries_user_filtered_idx` ON `entries` (`user_id`,`filtered`);--> statement-breakpoint
ALTER TABLE `feeds` ADD `filters` text DEFAULT '[]' NOT NULL;