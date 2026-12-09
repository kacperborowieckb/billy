PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_query_misses` (
	`miss_id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`tracker_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "query_misses_kind_check" CHECK("kind" IN ('percentile_or_median', 'correlation', 'forecast', 'trend', 'time_of_day', 'across_more_routines', 'text_search', 'other', 'compare_with_group', 'streak_by_group', 'done_rate_by_field', 'answered_by_script', 'no_data_no_tracker', 'no_data_before_first_entry'))
);
--> statement-breakpoint
INSERT INTO `__new_query_misses`(`miss_id`, `kind`, `tracker_id`, `recorded_at`) SELECT `miss_id`, `kind`, `tracker_id`, `recorded_at` FROM `query_misses`;--> statement-breakpoint
DROP TABLE `query_misses`;--> statement-breakpoint
ALTER TABLE `__new_query_misses` RENAME TO `query_misses`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `query_misses_tracker` ON `query_misses` (`tracker_id`);