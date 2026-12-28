DROP TRIGGER `schedules_changed_code_prompt`;--> statement-breakpoint
DROP TRIGGER `files_fts_insert`;--> statement-breakpoint
DROP TRIGGER `files_fts_update`;--> statement-breakpoint
DROP TRIGGER `files_fts_delete`;--> statement-breakpoint
DROP TRIGGER `trigger_wake_file_added`;--> statement-breakpoint
DROP TRIGGER `trigger_wake_file_changed`;--> statement-breakpoint
DROP TRIGGER `trigger_wake_file_deleted`;--> statement-breakpoint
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
	CONSTRAINT "schedules_action_check" CHECK("action" IN ('send_text', 'run_prompt', 'check_in', 'coach', 'night_review', 'run_stored_script', 'quiet_look', 'planned_job', 'first_look')),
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
CREATE TABLE `__new_files` (
	`file_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`kind` text NOT NULL,
	`media_type` text NOT NULL,
	`byte_size` integer NOT NULL,
	`page_count` integer,
	`duration_seconds` integer,
	`name` text NOT NULL,
	`source_event_id` text NOT NULL UNIQUE,
	`channel` text,
	`origin` text NOT NULL,
	`trust_level` text NOT NULL,
	`version` integer NOT NULL,
	`extract_state` text NOT NULL,
	`extract` text,
	`created_at` text NOT NULL,
	`job_id` text,
	CONSTRAINT "files_kind_check" CHECK("kind" IN ('photo', 'pdf', 'voice', 'text')),
	CONSTRAINT "files_origin_check" CHECK("origin" IN ('owner_sent', 'forwarded', 'background_job', 'billy_page', 'first_look')),
	CONSTRAINT "files_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "files_extract_state_check" CHECK("extract_state" IN ('pending', 'done', 'too_large', 'failed')),
	CONSTRAINT "files_extract_check" CHECK(("extract" IS NOT NULL) = ("extract_state" = 'done'))
);
--> statement-breakpoint
INSERT INTO `__new_files`(`file_id`, `owner_id`, `kind`, `media_type`, `byte_size`, `page_count`, `duration_seconds`, `name`, `source_event_id`, `channel`, `origin`, `trust_level`, `version`, `extract_state`, `extract`, `created_at`, `job_id`) SELECT `file_id`, `owner_id`, `kind`, `media_type`, `byte_size`, `page_count`, `duration_seconds`, `name`, `source_event_id`, `channel`, `origin`, `trust_level`, `version`, `extract_state`, `extract`, `created_at`, `job_id` FROM `files`;--> statement-breakpoint
DROP TABLE `files`;--> statement-breakpoint
ALTER TABLE `__new_files` RENAME TO `files`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `schedules_state_due` ON `schedules` (`state`,`next_due_at`);--> statement-breakpoint
CREATE INDEX `schedules_note` ON `schedules` (`note_id`);--> statement-breakpoint
CREATE INDEX `files_job` ON `files` (`job_id`);--> statement-breakpoint
CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_insert`
AFTER INSERT ON `files`
BEGIN
  INSERT INTO `files_fts` (`file_id`, `name`, `extract`) VALUES (NEW.`file_id`, NEW.`name`, coalesce(NEW.`extract`, ''));
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_update`
AFTER UPDATE OF `name`, `extract` ON `files`
BEGIN
  DELETE FROM `files_fts` WHERE `file_id` = OLD.`file_id`;
  INSERT INTO `files_fts` (`file_id`, `name`, `extract`) VALUES (NEW.`file_id`, NEW.`name`, coalesce(NEW.`extract`, ''));
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_delete`
AFTER DELETE ON `files`
BEGIN
  DELETE FROM `files_fts` WHERE `file_id` = OLD.`file_id`;
END;--> statement-breakpoint
CREATE TRIGGER trigger_wake_file_added
AFTER INSERT ON files
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_file_extracts = 1 AND NEW.extract IS NOT NULL;
END;--> statement-breakpoint
CREATE TRIGGER trigger_wake_file_changed
AFTER UPDATE OF name, extract ON files
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_file_extracts = 1;
END;--> statement-breakpoint
CREATE TRIGGER trigger_wake_file_deleted
AFTER DELETE ON files
BEGIN
  UPDATE triggers SET wake_sequence = wake_sequence + 1 WHERE state = 'active' AND watches_file_extracts = 1;
END;
