CREATE TABLE `follow_up_habits` (
	`follow_up_group` text PRIMARY KEY,
	`habit_id` text NOT NULL UNIQUE,
	`habit` text NOT NULL,
	`learned_at` text NOT NULL,
	CONSTRAINT "follow_up_habits_group_check" CHECK("follow_up_group" IN ('night', 'morning', 'afternoon', 'evening', 'weekday', 'weekend')),
	CONSTRAINT "follow_up_habits_habit_check" CHECK("habit" IN ('prefer', 'avoid', 'fewer'))
);
--> statement-breakpoint
ALTER TABLE `proactive_messages` ADD `sent_time_zone` text;--> statement-breakpoint
CREATE TABLE `__new_night_review_changes` (
	`change_id` text PRIMARY KEY,
	`run_event_id` text NOT NULL,
	`kind` text NOT NULL,
	`note_ids` text NOT NULL,
	`message_event_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "night_review_changes_kind_check" CHECK("kind" IN ('save', 'replace', 'close', 'habit'))
);
--> statement-breakpoint
INSERT INTO `__new_night_review_changes`(`change_id`, `run_event_id`, `kind`, `note_ids`, `message_event_id`, `recorded_at`) SELECT `change_id`, `run_event_id`, `kind`, `note_ids`, `message_event_id`, `recorded_at` FROM `night_review_changes`;--> statement-breakpoint
DROP TABLE `night_review_changes`;--> statement-breakpoint
ALTER TABLE `__new_night_review_changes` RENAME TO `night_review_changes`;--> statement-breakpoint
CREATE TABLE `__new_night_review_steps` (
	`step` text PRIMARY KEY,
	`cursor` text NOT NULL,
	`failed_nights` integer DEFAULT 0 NOT NULL,
	`failed_input_end` text,
	`last_run_event_id` text,
	`last_outcome` text,
	CONSTRAINT "night_review_steps_step_check" CHECK("step" IN ('memory', 'outcomes', 'habits'))
);
--> statement-breakpoint
INSERT INTO `__new_night_review_steps`(`step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome`) SELECT `step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome` FROM `night_review_steps`;--> statement-breakpoint
DROP TABLE `night_review_steps`;--> statement-breakpoint
ALTER TABLE `__new_night_review_steps` RENAME TO `night_review_steps`;--> statement-breakpoint
CREATE INDEX `night_review_changes_recorded` ON `night_review_changes` (`recorded_at`);--> statement-breakpoint
INSERT INTO `night_review_steps`(`step`, `cursor`) VALUES ('habits', json_object('windowEndsAt', '', 'eventId', ''));
