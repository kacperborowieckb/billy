ALTER TABLE `background_job_messages` ADD `file_id` text;--> statement-breakpoint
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
	CONSTRAINT "files_origin_check" CHECK("origin" IN ('owner_sent', 'forwarded', 'background_job')),
	CONSTRAINT "files_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "files_extract_state_check" CHECK("extract_state" IN ('pending', 'done', 'too_large', 'failed')),
	CONSTRAINT "files_extract_check" CHECK(("extract" IS NOT NULL) = ("extract_state" = 'done'))
);
--> statement-breakpoint
INSERT INTO `__new_files`(`file_id`, `owner_id`, `kind`, `media_type`, `byte_size`, `page_count`, `duration_seconds`, `name`, `source_event_id`, `channel`, `origin`, `trust_level`, `version`, `extract_state`, `extract`, `created_at`) SELECT `file_id`, `owner_id`, `kind`, `media_type`, `byte_size`, `page_count`, `duration_seconds`, `name`, `source_event_id`, `channel`, `origin`, `trust_level`, `version`, `extract_state`, `extract`, `created_at` FROM `files`;--> statement-breakpoint
DROP TABLE `files`;--> statement-breakpoint
ALTER TABLE `__new_files` RENAME TO `files`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `files_job` ON `files` (`job_id`);--> statement-breakpoint
CREATE TRIGGER `files_fts_insert`
AFTER INSERT ON `files`
BEGIN
  INSERT INTO `files_fts` (`file_id`, `name`, `extract`) VALUES (NEW.`file_id`, NEW.`name`, coalesce(NEW.`extract`, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `files_fts_update`
AFTER UPDATE OF `name`, `extract` ON `files`
BEGIN
  DELETE FROM `files_fts` WHERE `file_id` = OLD.`file_id`;
  INSERT INTO `files_fts` (`file_id`, `name`, `extract`) VALUES (NEW.`file_id`, NEW.`name`, coalesce(NEW.`extract`, ''));
END;
--> statement-breakpoint
CREATE TRIGGER `files_fts_delete`
AFTER DELETE ON `files`
BEGIN
  DELETE FROM `files_fts` WHERE `file_id` = OLD.`file_id`;
END;
