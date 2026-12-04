CREATE TABLE `forget_guard` (
	`slot` integer PRIMARY KEY,
	`forget_id` text NOT NULL,
	`approval_id` text NOT NULL,
	`opened_at` text NOT NULL,
	CONSTRAINT "forget_guard_one_row" CHECK("slot" = 0)
);
--> statement-breakpoint
CREATE TABLE `forget_runs` (
	`forget_id` text NOT NULL,
	`step` text NOT NULL,
	`recorded_at` text NOT NULL,
	CONSTRAINT `forget_runs_pk` PRIMARY KEY(`forget_id`, `step`)
);
--> statement-breakpoint
ALTER TABLE `mcp_read_ids` ADD `event_id` text;