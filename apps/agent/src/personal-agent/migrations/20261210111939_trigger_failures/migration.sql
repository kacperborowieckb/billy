ALTER TABLE `mcp_connections` ADD `sign_in_id` text;--> statement-breakpoint
ALTER TABLE `triggers` ADD `paused_for` text;--> statement-breakpoint
ALTER TABLE `triggers` ADD `failing_since` text;--> statement-breakpoint
ALTER TABLE `triggers` ADD `told_unchecked` integer DEFAULT false NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_trigger_notices` (
	`notice_id` text PRIMARY KEY,
	`trigger_id` text NOT NULL,
	`kind` text NOT NULL,
	`state` text NOT NULL,
	`send_at` text NOT NULL,
	CONSTRAINT "trigger_notices_kind_check" CHECK("kind" IN ('ended', 'lost_access', 'account_changed', 'tracker_deleted', 'broken_check', 'unchecked')),
	CONSTRAINT "trigger_notices_state_check" CHECK("state" IN ('waiting', 'sending'))
);
--> statement-breakpoint
INSERT INTO `__new_trigger_notices`(`notice_id`, `trigger_id`, `kind`, `state`, `send_at`) SELECT `notice_id`, `trigger_id`, `kind`, `state`, `send_at` FROM `trigger_notices`;--> statement-breakpoint
DROP TABLE `trigger_notices`;--> statement-breakpoint
ALTER TABLE `__new_trigger_notices` RENAME TO `trigger_notices`;--> statement-breakpoint
PRAGMA foreign_keys=ON;