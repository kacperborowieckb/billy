CREATE TABLE `model_call_traces` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`recorded_at` text NOT NULL,
	`event_id` text,
	`task` text NOT NULL,
	`system_hash` text NOT NULL,
	`tool_definitions_hash` text NOT NULL,
	`record` text NOT NULL,
	`content` text NOT NULL,
	`removed_by_forget` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE INDEX `model_call_traces_event` ON `model_call_traces` (`event_id`);