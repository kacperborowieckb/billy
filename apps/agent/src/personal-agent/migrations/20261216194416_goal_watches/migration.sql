ALTER TABLE `triggers` ADD `goal_plan_id` text;--> statement-breakpoint
ALTER TABLE `goal_helps` ADD `trigger_id` text;--> statement-breakpoint
ALTER TABLE `quiet_looks` ADD `watch_suggested_at` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_goal_helps` (
	`help_id` text PRIMARY KEY,
	`goal_plan_id` text NOT NULL,
	`look_event_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`result` text,
	`calendar_event` text,
	`trigger_id` text,
	`trust_level` text NOT NULL,
	`source_ids` text NOT NULL,
	`urgent` integer NOT NULL,
	`created_at` text NOT NULL,
	`message_event_id` text,
	`told_at` text,
	`answer` text,
	`answer_event_id` text,
	`outcome` text,
	`settled_at` text,
	CONSTRAINT "goal_helps_kind_check" CHECK("kind" IN ('result', 'question', 'web_search', 'plan_paused', 'watch')),
	CONSTRAINT "goal_helps_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "goal_helps_answer_check" CHECK("answer" IS NULL OR "answer" IN ('shown', 'yes', 'not_now', 'no')),
	CONSTRAINT "goal_helps_outcome_check" CHECK("outcome" IS NULL OR "outcome" IN ('answered', 'ignored', 'passed'))
);
--> statement-breakpoint
INSERT INTO `__new_goal_helps`(`help_id`, `goal_plan_id`, `look_event_id`, `kind`, `text`, `result`, `calendar_event`, `trust_level`, `source_ids`, `urgent`, `created_at`, `message_event_id`, `told_at`, `answer`, `answer_event_id`, `outcome`, `settled_at`) SELECT `help_id`, `goal_plan_id`, `look_event_id`, `kind`, `text`, `result`, `calendar_event`, `trust_level`, `source_ids`, `urgent`, `created_at`, `message_event_id`, `told_at`, `answer`, `answer_event_id`, `outcome`, `settled_at` FROM `goal_helps`;--> statement-breakpoint
DROP TABLE `goal_helps`;--> statement-breakpoint
ALTER TABLE `__new_goal_helps` RENAME TO `goal_helps`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `goal_helps_goal_plan` ON `goal_helps` (`goal_plan_id`);--> statement-breakpoint
CREATE INDEX `goal_helps_message` ON `goal_helps` (`message_event_id`);