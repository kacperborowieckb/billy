DROP TRIGGER `schedules_changed_code_prompt`;--> statement-breakpoint
DROP TRIGGER `turn_traces_no_update`;--> statement-breakpoint
DROP TRIGGER `turn_traces_no_recent_delete`;--> statement-breakpoint
CREATE TABLE `night_review_changes` (
	`change_id` text PRIMARY KEY,
	`run_event_id` text NOT NULL,
	`kind` text NOT NULL,
	`note_ids` text NOT NULL,
	`message_event_id` text,
	`recorded_at` text NOT NULL,
	CONSTRAINT "night_review_changes_kind_check" CHECK("kind" IN ('save', 'replace', 'close'))
);
--> statement-breakpoint
CREATE TABLE `night_review_steps` (
	`step` text PRIMARY KEY,
	`cursor` text NOT NULL,
	`failed_nights` integer DEFAULT 0 NOT NULL,
	`failed_input_end` text,
	`last_run_event_id` text,
	`last_outcome` text,
	CONSTRAINT "night_review_steps_step_check" CHECK("step" IN ('memory'))
);
--> statement-breakpoint
INSERT INTO `night_review_steps`(`step`, `cursor`) SELECT 'memory', json_object('messages', coalesce(max(`sequence`), 0)) FROM `inbox_events`;--> statement-breakpoint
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
	CONSTRAINT "schedules_action_check" CHECK("action" IN ('send_text', 'run_prompt', 'check_in', 'coach', 'night_review', 'run_stored_script')),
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
CREATE TABLE `__new_turn_traces` (
	`sequence` integer PRIMARY KEY AUTOINCREMENT,
	`owner_id` text NOT NULL,
	`recorded_at` text NOT NULL,
	`event_id` text NOT NULL,
	`result` text NOT NULL,
	`record` text NOT NULL,
	CONSTRAINT "turn_traces_result_check" CHECK("result" IN ('model_replied', 'model_failed', 'reminder_delivered', 'reminder_delivery_failed', 'scheduled_task_replied', 'scheduled_task_failed', 'scheduled_task_skipped', 'proactive_message_sent', 'proactive_message_failed', 'proactive_message_held', 'proactive_message_folded', 'proactive_message_skipped', 'trigger_replied', 'trigger_failed', 'trigger_check_fired', 'trigger_check_failed', 'stored_script_ran', 'stored_script_failed', 'night_review_ran', 'night_review_failed'))
);
--> statement-breakpoint
INSERT INTO `__new_turn_traces`(`sequence`, `owner_id`, `recorded_at`, `event_id`, `result`, `record`) SELECT `sequence`, `owner_id`, `recorded_at`, `event_id`, `result`, `record` FROM `turn_traces`;--> statement-breakpoint
DELETE FROM `sqlite_sequence` WHERE `name` = '__new_turn_traces';--> statement-breakpoint
INSERT INTO `sqlite_sequence`(`name`, `seq`)
SELECT '__new_turn_traces', `seq`
FROM `sqlite_sequence`
WHERE `name` = 'turn_traces';--> statement-breakpoint
CREATE TABLE `__kept_trace_request_part_uses` AS SELECT `trace_sequence`, `kind`, `task`, `hash` FROM `trace_request_part_uses`;--> statement-breakpoint
DROP TABLE `turn_traces`;--> statement-breakpoint
ALTER TABLE `__new_turn_traces` RENAME TO `turn_traces`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
INSERT OR IGNORE INTO `trace_request_part_uses`(`trace_sequence`, `kind`, `task`, `hash`) SELECT `trace_sequence`, `kind`, `task`, `hash` FROM `__kept_trace_request_part_uses`;--> statement-breakpoint
DROP TABLE `__kept_trace_request_part_uses`;--> statement-breakpoint
CREATE INDEX `schedules_state_due` ON `schedules` (`state`,`next_due_at`);--> statement-breakpoint
CREATE INDEX `schedules_note` ON `schedules` (`note_id`);--> statement-breakpoint
CREATE INDEX `turn_traces_event` ON `turn_traces` (`event_id`);--> statement-breakpoint
CREATE INDEX `night_review_changes_recorded` ON `night_review_changes` (`recorded_at`);--> statement-breakpoint
CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;--> statement-breakpoint
CREATE TRIGGER turn_traces_no_update
BEFORE UPDATE ON turn_traces
BEGIN SELECT RAISE(ABORT, 'Traces are append-only'); END;--> statement-breakpoint
CREATE TRIGGER turn_traces_no_recent_delete
BEFORE DELETE ON turn_traces
WHEN OLD.recorded_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-7 days')
  AND NOT EXISTS (SELECT 1 FROM forget_guard)
BEGIN SELECT RAISE(ABORT, 'Traces newer than the retention floor cannot be deleted'); END;
