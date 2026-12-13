ALTER TABLE `proactive_messages` ADD `outcome_label` text CONSTRAINT "proactive_messages_outcome_label_check" CHECK("outcome_label" IS NULL OR "outcome_label" IN ('useful', 'not_useful', 'unclear'));--> statement-breakpoint
ALTER TABLE `proactive_messages` ADD `kind` text CONSTRAINT "proactive_messages_kind_check" CHECK("kind" IS NULL OR "kind" IN ('brief', 'follow_up', 'check_in', 'coaching'));--> statement-breakpoint
CREATE TABLE `__new_night_review_steps` (
	`step` text PRIMARY KEY,
	`cursor` text NOT NULL,
	`failed_nights` integer DEFAULT 0 NOT NULL,
	`failed_input_end` text,
	`last_run_event_id` text,
	`last_outcome` text,
	CONSTRAINT "night_review_steps_step_check" CHECK("step" IN ('memory', 'outcomes'))
);
--> statement-breakpoint
INSERT INTO `__new_night_review_steps`(`step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome`) SELECT `step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome` FROM `night_review_steps`;--> statement-breakpoint
DROP TABLE `night_review_steps`;--> statement-breakpoint
ALTER TABLE `__new_night_review_steps` RENAME TO `night_review_steps`;--> statement-breakpoint
INSERT INTO `night_review_steps`(`step`, `cursor`) VALUES ('outcomes', json_object('windowEndsAt', '', 'eventId', ''));
