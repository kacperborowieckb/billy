DROP TRIGGER `file_text_read_in_proactive`;--> statement-breakpoint
DROP TRIGGER `schedules_changed_code_prompt`;--> statement-breakpoint
CREATE TABLE `goal_helps` (
	`help_id` text PRIMARY KEY,
	`goal_plan_id` text NOT NULL,
	`look_event_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`result` text,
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
	CONSTRAINT "goal_helps_kind_check" CHECK("kind" IN ('result', 'question', 'web_search', 'plan_paused')),
	CONSTRAINT "goal_helps_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "goal_helps_answer_check" CHECK("answer" IS NULL OR "answer" IN ('shown', 'yes', 'not_now', 'no')),
	CONSTRAINT "goal_helps_outcome_check" CHECK("outcome" IS NULL OR "outcome" IN ('answered', 'ignored', 'passed'))
);
--> statement-breakpoint
CREATE TABLE `quiet_look_subjects` (
	`subject` text PRIMARY KEY,
	`state` text NOT NULL,
	`seen_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `quiet_looks` (
	`event_id` text PRIMARY KEY,
	`started_at` text NOT NULL,
	`result` text,
	CONSTRAINT "quiet_looks_result_check" CHECK("result" IS NULL OR "result" IN ('nothing_new', 'silent', 'help', 'cost_budget', 'cost_limit', 'stopped', 'interrupted', 'failed'))
);
--> statement-breakpoint
ALTER TABLE `goal_plans` ADD `web_search` text;--> statement-breakpoint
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
	CONSTRAINT "schedules_action_check" CHECK("action" IN ('send_text', 'run_prompt', 'check_in', 'coach', 'night_review', 'run_stored_script', 'quiet_look')),
	CONSTRAINT "schedules_set_by_check" CHECK("set_by" IN ('owner', 'agent')),
	CONSTRAINT "schedules_state_check" CHECK("state" IN ('active', 'done', 'cancelled')),
	CONSTRAINT "schedules_recurrence_check" CHECK(("recurrence" IS NULL) = ("recurrence_time_zone" IS NULL))
);
--> statement-breakpoint
INSERT INTO `__new_schedules`(`schedule_id`, `owner_id`, `action`, `set_by`, `text`, `prompt_origin`, `note_id`, `next_due_at`, `recurrence`, `recurrence_time_zone`, `state`, `source_event_id`, `request_key`, `created_at`, `changed_at`) SELECT `schedule_id`, `owner_id`, `action`, `set_by`, `text`, `prompt_origin`, `note_id`, `next_due_at`, `recurrence`, `recurrence_time_zone`, `state`, `source_event_id`, `request_key`, `created_at`, `changed_at` FROM `schedules`;--> statement-breakpoint
DROP TABLE `schedules`;--> statement-breakpoint
ALTER TABLE `__new_schedules` RENAME TO `schedules`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
INSERT INTO `schedule_open_loops` SELECT * FROM `__schedule_open_loops_copy`;--> statement-breakpoint
DROP TABLE `__schedule_open_loops_copy`;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_write_back_markers` (
	`event_id` text PRIMARY KEY,
	`kind` text NOT NULL,
	`local_time` text NOT NULL,
	`recorded_at` text NOT NULL,
	CONSTRAINT "write_back_markers_kind_check" CHECK("kind" IN ('Brief', 'Follow-up', 'Scheduled Task', 'Reminder', 'Schedule', 'Check-in', 'Coaching', 'Trigger', 'Goal'))
);
--> statement-breakpoint
INSERT INTO `__new_write_back_markers`(`event_id`, `kind`, `local_time`, `recorded_at`) SELECT `event_id`, `kind`, `local_time`, `recorded_at` FROM `write_back_markers`;--> statement-breakpoint
DROP TABLE `write_back_markers`;--> statement-breakpoint
ALTER TABLE `__new_write_back_markers` RENAME TO `write_back_markers`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_proactive_messages` (
	`event_id` text PRIMARY KEY,
	`sent_message_id` text,
	`open_loop_ids` text NOT NULL,
	`outcome` text,
	`planned_at` text NOT NULL,
	`sent_at` text,
	`sent_time_zone` text,
	`window_ends_at` text,
	`connected_event_id` text UNIQUE,
	`outcome_label` text,
	`kind` text,
	CONSTRAINT "proactive_messages_outcome_check" CHECK("outcome" IS NULL OR "outcome" IN ('acted', 'replied', 'muted', 'ignored')),
	CONSTRAINT "proactive_messages_outcome_sent_check" CHECK("outcome" IS NULL OR ("sent_message_id" IS NOT NULL AND "window_ends_at" IS NOT NULL)),
	CONSTRAINT "proactive_messages_outcome_label_check" CHECK("outcome_label" IS NULL OR "outcome_label" IN ('useful', 'not_useful', 'unclear')),
	CONSTRAINT "proactive_messages_kind_check" CHECK("kind" IS NULL OR "kind" IN ('brief', 'follow_up', 'check_in', 'coaching', 'goal'))
);
--> statement-breakpoint
INSERT INTO `__new_proactive_messages`(`event_id`, `sent_message_id`, `open_loop_ids`, `outcome`, `planned_at`, `sent_at`, `sent_time_zone`, `window_ends_at`, `connected_event_id`, `outcome_label`, `kind`) SELECT `event_id`, `sent_message_id`, `open_loop_ids`, `outcome`, `planned_at`, `sent_at`, `sent_time_zone`, `window_ends_at`, `connected_event_id`, `outcome_label`, `kind` FROM `proactive_messages`;--> statement-breakpoint
DROP TABLE `proactive_messages`;--> statement-breakpoint
ALTER TABLE `__new_proactive_messages` RENAME TO `proactive_messages`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `schedules_state_due` ON `schedules` (`state`,`next_due_at`);--> statement-breakpoint
CREATE INDEX `schedules_note` ON `schedules` (`note_id`);--> statement-breakpoint
CREATE INDEX `proactive_messages_sent_at` ON `proactive_messages` (`sent_at`);--> statement-breakpoint
CREATE INDEX `goal_helps_goal_plan` ON `goal_helps` (`goal_plan_id`);--> statement-breakpoint
CREATE INDEX `goal_helps_message` ON `goal_helps` (`message_event_id`);--> statement-breakpoint
CREATE INDEX `quiet_looks_started_at` ON `quiet_looks` (`started_at`);--> statement-breakpoint
CREATE TRIGGER file_text_read_in_proactive
AFTER INSERT ON proactive_messages
BEGIN
  INSERT OR IGNORE INTO file_text_reads (file_id, event_id)
  SELECT file_id, NEW.event_id FROM file_record_copies WHERE instr(NEW.open_loop_ids, record_id) > 0;
END;--> statement-breakpoint
CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;
