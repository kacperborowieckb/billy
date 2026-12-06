CREATE TABLE `query_misses` (
	`miss_id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`tracker_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "query_misses_kind_check" CHECK("kind" IN ('percentile_or_median', 'correlation', 'forecast', 'trend', 'time_of_day', 'across_more_routines', 'text_search', 'other', 'compare_with_group', 'streak_by_group', 'done_rate_by_field'))
);
--> statement-breakpoint
CREATE INDEX `query_misses_tracker` ON `query_misses` (`tracker_id`);