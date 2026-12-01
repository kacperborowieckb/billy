CREATE TABLE `turn_unallowed_changes` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `turn_unallowed_changes_event` ON `turn_unallowed_changes` (`event_id`);