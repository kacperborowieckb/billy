CREATE TABLE `check_in_answers` (
	`routine_id` text NOT NULL,
	`routine_version` integer NOT NULL,
	`period` text NOT NULL,
	`entry_id` text NOT NULL,
	`source_event_id` text NOT NULL,
	`answered_at` text NOT NULL,
	CONSTRAINT `check_in_answers_pk` PRIMARY KEY(`routine_id`, `routine_version`, `period`)
);
--> statement-breakpoint
CREATE TABLE `routine_versions` (
	`routine_id` text NOT NULL,
	`version` integer NOT NULL,
	`manifest` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `routine_versions_pk` PRIMARY KEY(`routine_id`, `version`)
);
--> statement-breakpoint
CREATE TABLE `routines` (
	`routine_id` text PRIMARY KEY,
	`name` text NOT NULL,
	`state` text NOT NULL,
	`current_version` integer NOT NULL,
	`origin` text NOT NULL,
	`trust_level` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	`changed_at` text NOT NULL,
	CONSTRAINT "routines_state_check" CHECK("state" IN ('active')),
	CONSTRAINT "routines_origin_check" CHECK("origin" IN ('owner_asked')),
	CONSTRAINT "routines_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `tracker_entries` (
	`entry_id` text PRIMARY KEY,
	`routine_id` text NOT NULL,
	`tracker_id` text NOT NULL,
	`tracker_version` integer NOT NULL,
	`period` text NOT NULL,
	`values` text NOT NULL,
	`origin` text NOT NULL,
	`record_state` text NOT NULL,
	`trust_level` text NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "tracker_entries_origin_check" CHECK("origin" IN ('check_in')),
	CONSTRAINT "tracker_entries_record_state_check" CHECK("record_state" IN ('confirmed', 'draft')),
	CONSTRAINT "tracker_entries_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `tracker_versions` (
	`tracker_id` text NOT NULL,
	`routine_id` text NOT NULL,
	`version` integer NOT NULL,
	`fields` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `tracker_versions_pk` PRIMARY KEY(`tracker_id`, `version`)
);
--> statement-breakpoint
CREATE TABLE `trackers` (
	`tracker_id` text PRIMARY KEY,
	`routine_id` text NOT NULL,
	`name` text NOT NULL,
	`current_version` integer NOT NULL,
	`created_at` text NOT NULL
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
	CONSTRAINT "schedules_action_check" CHECK("action" IN ('send_text', 'run_prompt', 'check_in')),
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
CREATE INDEX `schedules_state_due` ON `schedules` (`state`,`next_due_at`);--> statement-breakpoint
CREATE INDEX `schedules_note` ON `schedules` (`note_id`);--> statement-breakpoint
CREATE INDEX `tracker_entries_tracker_period` ON `tracker_entries` (`tracker_id`,`period`);--> statement-breakpoint
CREATE INDEX `trackers_routine` ON `trackers` (`routine_id`);--> statement-breakpoint
CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;
