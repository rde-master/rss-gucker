CREATE TABLE `stats_daily` (
	`day` text NOT NULL,
	`user_id` integer NOT NULL,
	`metric` text NOT NULL,
	`feed_id` integer DEFAULT 0 NOT NULL,
	`dim` text DEFAULT '' NOT NULL,
	`value` real NOT NULL,
	PRIMARY KEY(`user_id`, `day`, `metric`, `feed_id`, `dim`)
);
--> statement-breakpoint
CREATE INDEX `stats_daily_day_idx` ON `stats_daily` (`day`);