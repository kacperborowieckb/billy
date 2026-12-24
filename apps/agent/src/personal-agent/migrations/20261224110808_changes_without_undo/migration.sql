CREATE TABLE `changes_without_undo` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`change` text NOT NULL,
	`recorded_at` text NOT NULL,
	CONSTRAINT `changes_without_undo_event_id_tool_call_id_unique` UNIQUE(`event_id`,`tool_call_id`)
);
--> statement-breakpoint
CREATE INDEX `changes_without_undo_recorded` ON `changes_without_undo` (`recorded_at`);