PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_write_back_markers` (
	`event_id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`local_time` text NOT NULL,
	`recorded_at` text NOT NULL,
	CONSTRAINT "write_back_markers_kind_check" CHECK("kind" IN ('Brief', 'Follow-up', 'Scheduled Task', 'Reminder', 'Schedule', 'Check-in', 'Coaching'))
);
--> statement-breakpoint
INSERT INTO `__new_write_back_markers`(`event_id`, `kind`, `local_time`, `recorded_at`) SELECT `event_id`, `kind`, `local_time`, `recorded_at` FROM `write_back_markers`;--> statement-breakpoint
DROP TABLE `write_back_markers`;--> statement-breakpoint
ALTER TABLE `__new_write_back_markers` RENAME TO `write_back_markers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;