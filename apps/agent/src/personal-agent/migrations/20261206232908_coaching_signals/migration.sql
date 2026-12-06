CREATE TABLE `coaching_signals` (
	`signal_key` text PRIMARY KEY,
	`routine_id` text NOT NULL,
	`other_routine_id` text,
	`kind` text NOT NULL,
	`numbers` text NOT NULL,
	`state` text NOT NULL,
	`found_at` text NOT NULL,
	`sent_at` text,
	`proactive_event_id` text,
	`cool_down_until` text,
	CONSTRAINT "coaching_signals_kind_check" CHECK("kind" IN ('best', 'streak_milestone', 'count_milestone', 'target_lower', 'target_raise', 'progression', 'log_time', 'missed_weekday', 'trend', 'pattern', 'new_metric')),
	CONSTRAINT "coaching_signals_state_check" CHECK("state" IN ('new', 'sent', 'applied', 'rejected', 'ignored'))
);
--> statement-breakpoint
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
	CONSTRAINT "schedules_action_check" CHECK("action" IN ('send_text', 'run_prompt', 'check_in', 'coach')),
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
CREATE TABLE `__new_owner_preferences` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`source` text DEFAULT 'owner' NOT NULL,
	`source_event_id` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT "owner_preferences_key_check" CHECK("key" IN ('time_zone', 'quiet_hours', 'muted_proactive_messages', 'proactive_message_budget', 'identity_preset', 'primary_channel', 'coaching_level', 'muted_coaching_signals'))
);
--> statement-breakpoint
INSERT INTO `__new_owner_preferences`(`key`, `value`, `source`, `source_event_id`, `changed_at`) SELECT `key`, `value`, `source`, `source_event_id`, `changed_at` FROM `owner_preferences`;--> statement-breakpoint
DROP TABLE `owner_preferences`;--> statement-breakpoint
ALTER TABLE `__new_owner_preferences` RENAME TO `owner_preferences`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `schedules_state_due` ON `schedules` (`state`,`next_due_at`);--> statement-breakpoint
CREATE INDEX `schedules_note` ON `schedules` (`note_id`);--> statement-breakpoint
CREATE INDEX `coaching_signals_routine` ON `coaching_signals` (`routine_id`);--> statement-breakpoint
CREATE INDEX `coaching_signals_other_routine` ON `coaching_signals` (`other_routine_id`);--> statement-breakpoint
CREATE INDEX `coaching_signals_sent_at` ON `coaching_signals` (`sent_at`);--> statement-breakpoint
CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;
