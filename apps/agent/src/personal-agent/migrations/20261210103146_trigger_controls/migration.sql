CREATE TABLE `trigger_notices` (
	`notice_id` text PRIMARY KEY,
	`trigger_id` text NOT NULL,
	`kind` text NOT NULL,
	`state` text NOT NULL,
	`send_at` text NOT NULL,
	CONSTRAINT "trigger_notices_kind_check" CHECK("kind" IN ('ended')),
	CONSTRAINT "trigger_notices_state_check" CHECK("state" IN ('waiting', 'sending'))
);
--> statement-breakpoint
ALTER TABLE `trigger_versions` ADD `proposal_id` text;--> statement-breakpoint
ALTER TABLE `triggers` ADD `watched_since` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_triggers` (
	`trigger_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`state` text NOT NULL,
	`version` integer NOT NULL,
	`trust_level` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	`watched_tracker_ids` text NOT NULL,
	`watches_notes` integer NOT NULL,
	`watches_file_extracts` integer NOT NULL,
	`wake_sequence` integer DEFAULT 0 NOT NULL,
	`checked_sequence` integer DEFAULT 0 NOT NULL,
	`check_count` integer DEFAULT 0 NOT NULL,
	`usage_day` text,
	`last_checked_at` text,
	`last_failure` text,
	`watched_since` text,
	CONSTRAINT "triggers_state_check" CHECK("state" IN ('proposed', 'active', 'paused', 'ended', 'stopped')),
	CONSTRAINT "triggers_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_triggers`(`trigger_id`, `owner_id`, `state`, `version`, `trust_level`, `source_event_id`, `created_at`, `watched_tracker_ids`, `watches_notes`, `watches_file_extracts`, `wake_sequence`, `checked_sequence`, `check_count`, `usage_day`, `last_checked_at`, `last_failure`) SELECT `trigger_id`, `owner_id`, `state`, `version`, `trust_level`, `source_event_id`, `created_at`, `watched_tracker_ids`, `watches_notes`, `watches_file_extracts`, `wake_sequence`, `checked_sequence`, `check_count`, `usage_day`, `last_checked_at`, `last_failure` FROM `triggers`;--> statement-breakpoint
DROP TABLE `triggers`;--> statement-breakpoint
ALTER TABLE `__new_triggers` RENAME TO `triggers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `triggers_state` ON `triggers` (`state`);