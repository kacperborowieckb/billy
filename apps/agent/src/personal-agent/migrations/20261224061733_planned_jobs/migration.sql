DROP TRIGGER `schedules_changed_code_prompt`;--> statement-breakpoint
CREATE TABLE `planned_jobs` (
	`planned_job_id` text PRIMARY KEY,
	`goal_plan_id` text NOT NULL,
	`schedule_id` text NOT NULL,
	`task` text NOT NULL,
	`reason` text NOT NULL,
	`kind` text NOT NULL,
	`private_words` text NOT NULL,
	`finding_ids` text NOT NULL,
	`due_at` text NOT NULL,
	`state` text NOT NULL,
	`planned_in_event_id` text NOT NULL,
	`start_event_id` text,
	`watch_suggested_at` text,
	`trust_level` text NOT NULL,
	`source_connections` text NOT NULL,
	`own_accounts_read` text NOT NULL,
	`got_untrusted_file_text` integer NOT NULL,
	`may_hold_private_text` integer NOT NULL,
	`knows_private_text` integer NOT NULL,
	`record_ids` text NOT NULL,
	`planned_at` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT "planned_jobs_kind_check" CHECK("kind" IN ('research', 'draft')),
	CONSTRAINT "planned_jobs_state_check" CHECK("state" IN ('open', 'started', 'missed', 'replaced', 'stopped', 'closed')),
	CONSTRAINT "planned_jobs_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
ALTER TABLE `goal_plans` ADD `started_by` text DEFAULT 'owner' NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_goal_plans` (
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
	`started_by` text DEFAULT 'owner' NOT NULL,
	`web_search` text,
	`help_rules` text DEFAULT '[]' NOT NULL,
	CONSTRAINT "goal_plans_state_check" CHECK("state" IN ('active', 'paused', 'ended')),
	CONSTRAINT "goal_plans_end_reason_check" CHECK(("state" = 'ended') = ("end_reason" IS NOT NULL)),
	CONSTRAINT "goal_plans_notes_trust_level_check" CHECK("notes_trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "goal_plans_started_by_check" CHECK("started_by" IN ('owner', 'night_review'))
);
--> statement-breakpoint
INSERT INTO `__new_goal_plans`(`goal_plan_id`, `owner_id`, `goal`, `why`, `done_when`, `next_step`, `billy_can`, `notes_trust_level`, `routine_ids`, `profile_entry_ids`, `source_event_id`, `state`, `end_reason`, `version`, `created_at`, `changed_at`, `brief_event_id`, `shown_at`, `web_search`, `help_rules`) SELECT `goal_plan_id`, `owner_id`, `goal`, `why`, `done_when`, `next_step`, `billy_can`, `notes_trust_level`, `routine_ids`, `profile_entry_ids`, `source_event_id`, `state`, `end_reason`, `version`, `created_at`, `changed_at`, `brief_event_id`, `shown_at`, `web_search`, `help_rules` FROM `goal_plans`;--> statement-breakpoint
DROP TABLE `goal_plans`;--> statement-breakpoint
ALTER TABLE `__new_goal_plans` RENAME TO `goal_plans`;--> statement-breakpoint
UPDATE `goal_plans` SET `started_by` = 'night_review' WHERE `goal_plan_id` IN (
	SELECT json_extract(`journal_entries`.`record`, '$.goalPlanId') FROM `journal_entries`
	INNER JOIN `inbox_events` ON `inbox_events`.`event_id` = `journal_entries`.`event_id`
	INNER JOIN `schedules` ON `schedules`.`schedule_id` = `inbox_events`.`schedule_id`
	WHERE `journal_entries`.`kind` = 'GoalPlanStarted' AND `schedules`.`action` = 'night_review'
);--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE TABLE `__schedule_open_loops_copy` AS SELECT * FROM `schedule_open_loops`;--> statement-breakpoint
DELETE FROM `schedule_open_loops`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_schedules` (
	`schedule_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`action` text NOT NULL,
	`set_by` text NOT NULL,
	`text` text NOT NULL,
	`prompt_origin` text DEFAULT 'model_text' NOT NULL,
	`note_id` text,
	`next_due_at` text NOT NULL,
	`recurrence` text,
	`recurrence_time_zone` text,
	`state` text NOT NULL,
	`source_event_id` text NOT NULL,
	`request_key` text NOT NULL,
	`created_at` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT `fk_schedules_note_id_notes_note_id_fk` FOREIGN KEY (`note_id`) REFERENCES `notes`(`note_id`),
	CONSTRAINT `schedules_source_event_id_request_key_unique` UNIQUE(`source_event_id`,`request_key`),
	CONSTRAINT "schedules_action_check" CHECK("action" IN ('send_text', 'run_prompt', 'check_in', 'coach', 'night_review', 'run_stored_script', 'quiet_look', 'planned_job')),
	CONSTRAINT "schedules_set_by_check" CHECK("set_by" IN ('owner', 'agent')),
	CONSTRAINT "schedules_state_check" CHECK("state" IN ('active', 'done', 'cancelled')),
	CONSTRAINT "schedules_recurrence_check" CHECK(("recurrence" IS NULL) = ("recurrence_time_zone" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_schedules`(`schedule_id`, `owner_id`, `action`, `set_by`, `text`, `prompt_origin`, `note_id`, `next_due_at`, `recurrence`, `recurrence_time_zone`, `state`, `source_event_id`, `request_key`, `created_at`, `changed_at`) SELECT `schedule_id`, `owner_id`, `action`, `set_by`, `text`, `prompt_origin`, `note_id`, `next_due_at`, `recurrence`, `recurrence_time_zone`, `state`, `source_event_id`, `request_key`, `created_at`, `changed_at` FROM `schedules`;--> statement-breakpoint
DROP TABLE `schedules`;--> statement-breakpoint
ALTER TABLE `__new_schedules` RENAME TO `schedules`;--> statement-breakpoint
INSERT INTO `schedule_open_loops` SELECT * FROM `__schedule_open_loops_copy`;--> statement-breakpoint
DROP TABLE `__schedule_open_loops_copy`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_wake_reasons` (
	`event_id` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`reason` text NOT NULL,
	`woke_at` text NOT NULL,
	CONSTRAINT `wake_reasons_pk` PRIMARY KEY(`event_id`, `subject_kind`, `subject_id`),
	CONSTRAINT "wake_reasons_subject_kind_check" CHECK("subject_kind" IN ('goal_plan', 'schedule', 'trigger', 'chat')),
	CONSTRAINT "wake_reasons_reason_check" CHECK("reason" IN ('unfinished', 'job_started', 'planned', 'work_done', 'help_ready', 'nothing_useful', 'nothing_new', 'nothing_due', 'other_goal_chosen', 'quiet_week', 'waits_for_owner', 'budget', 'cost_limit', 'message_limit', 'daily_limit', 'quiet_hours', 'muted', 'joined_brief', 'paused', 'already_running', 'no_free_place', 'job_not_started', 'no_consent', 'not_trusted', 'too_late', 'no_time_zone', 'subject_changed', 'owner_first', 'interrupted', 'failed'))
);
--> statement-breakpoint
INSERT INTO `__new_wake_reasons`(`event_id`, `subject_kind`, `subject_id`, `reason`, `woke_at`) SELECT `event_id`, `subject_kind`, `subject_id`, `reason`, `woke_at` FROM `wake_reasons`;--> statement-breakpoint
DROP TABLE `wake_reasons`;--> statement-breakpoint
ALTER TABLE `__new_wake_reasons` RENAME TO `wake_reasons`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `schedules_state_due` ON `schedules` (`state`,`next_due_at`);--> statement-breakpoint
CREATE INDEX `schedules_note` ON `schedules` (`note_id`);--> statement-breakpoint
CREATE INDEX `wake_reasons_woke_at` ON `wake_reasons` (`woke_at`);--> statement-breakpoint
CREATE INDEX `wake_reasons_subject` ON `wake_reasons` (`subject_kind`,`subject_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `planned_jobs_one_open` ON `planned_jobs` (`goal_plan_id`) WHERE "planned_jobs"."state" = 'open';--> statement-breakpoint
CREATE INDEX `planned_jobs_goal` ON `planned_jobs` (`goal_plan_id`,`planned_at`);--> statement-breakpoint
CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;
