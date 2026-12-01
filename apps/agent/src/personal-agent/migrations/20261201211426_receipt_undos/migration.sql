CREATE TABLE `receipt_undos` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`event_id` text NOT NULL,
	`tool_call_id` text NOT NULL,
	`inverse` text NOT NULL,
	`listed` integer DEFAULT false NOT NULL,
	`owner_line` text,
	`recorded_at` text NOT NULL,
	`undone_at` text,
	CONSTRAINT `receipt_undos_event_id_tool_call_id_unique` UNIQUE(`event_id`,`tool_call_id`)
);
--> statement-breakpoint
CREATE INDEX `receipt_undos_listed` ON `receipt_undos` (`listed`,`undone_at`);