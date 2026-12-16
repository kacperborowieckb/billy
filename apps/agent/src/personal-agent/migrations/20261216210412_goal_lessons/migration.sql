ALTER TABLE `goal_plans` ADD `help_rules` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `goal_helps` ADD `self_started_kind` text;--> statement-breakpoint
ALTER TABLE `goal_helps` ADD `label` text;--> statement-breakpoint
ALTER TABLE `goal_helps` ADD `labelled_at` text;--> statement-breakpoint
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
	`self_started_kind` text,
	`label` text,
	`labelled_at` text,
	CONSTRAINT "goal_helps_kind_check" CHECK("kind" IN ('result', 'question', 'web_search', 'plan_paused', 'watch')),
	CONSTRAINT "goal_helps_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "goal_helps_answer_check" CHECK("answer" IS NULL OR "answer" IN ('shown', 'yes', 'not_now', 'no')),
	CONSTRAINT "goal_helps_outcome_check" CHECK("outcome" IS NULL OR "outcome" IN ('answered', 'ignored', 'passed')),
	CONSTRAINT "goal_helps_self_started_kind_check" CHECK("self_started_kind" IS NULL OR "self_started_kind" IN ('research', 'draft', 'watch')),
	CONSTRAINT "goal_helps_label_check" CHECK("label" IS NULL OR "label" IN ('useful', 'not_useful', 'unclear')),
	CONSTRAINT "goal_helps_labelled_at_check" CHECK(("label" IS NULL) = ("labelled_at" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_goal_helps`(`help_id`, `goal_plan_id`, `look_event_id`, `kind`, `text`, `result`, `calendar_event`, `trigger_id`, `trust_level`, `source_ids`, `urgent`, `created_at`, `message_event_id`, `told_at`, `answer`, `answer_event_id`, `outcome`, `settled_at`) SELECT `help_id`, `goal_plan_id`, `look_event_id`, `kind`, `text`, `result`, `calendar_event`, `trigger_id`, `trust_level`, `source_ids`, `urgent`, `created_at`, `message_event_id`, `told_at`, `answer`, `answer_event_id`, `outcome`, `settled_at` FROM `goal_helps`;--> statement-breakpoint
DROP TABLE `goal_helps`;--> statement-breakpoint
ALTER TABLE `__new_goal_helps` RENAME TO `goal_helps`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_night_review_steps` (
	`step` text PRIMARY KEY,
	`cursor` text NOT NULL,
	`failed_nights` integer DEFAULT 0 NOT NULL,
	`failed_input_end` text,
	`last_run_event_id` text,
	`last_outcome` text,
	CONSTRAINT "night_review_steps_step_check" CHECK("step" IN ('memory', 'outcomes', 'goal_help', 'habits', 'goals'))
);
--> statement-breakpoint
INSERT INTO `__new_night_review_steps`(`step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome`) SELECT `step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome` FROM `night_review_steps`;--> statement-breakpoint
DROP TABLE `night_review_steps`;--> statement-breakpoint
ALTER TABLE `__new_night_review_steps` RENAME TO `night_review_steps`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `goal_helps_goal_plan` ON `goal_helps` (`goal_plan_id`);--> statement-breakpoint
CREATE INDEX `goal_helps_message` ON `goal_helps` (`message_event_id`);--> statement-breakpoint
UPDATE `goal_helps` SET `self_started_kind` = 'watch' WHERE `kind` = 'watch';--> statement-breakpoint
UPDATE `goal_helps` SET `self_started_kind` = CASE WHEN instr(`text`, 'http') > 0 THEN 'research' ELSE 'draft' END WHERE `kind` = 'result' AND `look_event_id` IN (SELECT `event_id` FROM `quiet_looks` WHERE `result` = 'job_started');--> statement-breakpoint
INSERT INTO `night_review_steps`(`step`, `cursor`) VALUES ('goal_help', json_object('windowEndsAt', '', 'helpId', ''));
