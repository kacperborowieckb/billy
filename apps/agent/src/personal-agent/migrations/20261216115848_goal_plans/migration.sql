CREATE TABLE `goal_plan_questions` (
	`question_id` text PRIMARY KEY,
	`goal_plan_id` text NOT NULL,
	`evidence_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`brief_event_id` text,
	`asked_at` text,
	`answer` text,
	CONSTRAINT `goal_plan_questions_evidence` UNIQUE(`goal_plan_id`,`evidence_id`)
);
--> statement-breakpoint
CREATE TABLE `goal_plans` (
	`goal_plan_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`goal` text NOT NULL,
	`why` text NOT NULL,
	`done_when` text NOT NULL,
	`next_step` text NOT NULL,
	`billy_can` text NOT NULL,
	`notes_trust_level` text NOT NULL,
	`routine_ids` text NOT NULL,
	`profile_entry_ids` text NOT NULL,
	`source_event_id` text NOT NULL,
	`state` text NOT NULL,
	`end_reason` text,
	`version` integer NOT NULL,
	`created_at` text NOT NULL,
	`changed_at` text NOT NULL,
	`brief_event_id` text,
	`shown_at` text,
	CONSTRAINT "goal_plans_state_check" CHECK("state" IN ('active', 'paused', 'ended')),
	CONSTRAINT "goal_plans_end_reason_check" CHECK(("state" = 'ended') = ("end_reason" IS NOT NULL)),
	CONSTRAINT "goal_plans_notes_trust_level_check" CHECK("notes_trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `__new_night_review_steps` (
	`step` text PRIMARY KEY,
	`cursor` text NOT NULL,
	`failed_nights` integer DEFAULT 0 NOT NULL,
	`failed_input_end` text,
	`last_run_event_id` text,
	`last_outcome` text,
	CONSTRAINT "night_review_steps_step_check" CHECK("step" IN ('memory', 'outcomes', 'habits', 'goals'))
);
--> statement-breakpoint
INSERT INTO `__new_night_review_steps`(`step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome`) SELECT `step`, `cursor`, `failed_nights`, `failed_input_end`, `last_run_event_id`, `last_outcome` FROM `night_review_steps`;--> statement-breakpoint
DROP TABLE `night_review_steps`;--> statement-breakpoint
ALTER TABLE `__new_night_review_steps` RENAME TO `night_review_steps`;--> statement-breakpoint
CREATE INDEX `goal_plan_questions_brief` ON `goal_plan_questions` (`brief_event_id`);--> statement-breakpoint
INSERT INTO `night_review_steps`(`step`, `cursor`) SELECT 'goals', json_object('messages', coalesce(max(`sequence`), 0), 'factsAddedThrough', '', 'routineNumbersHash', '') FROM `inbox_events`;
