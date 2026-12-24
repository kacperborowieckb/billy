DROP TRIGGER `files_fts_insert`;--> statement-breakpoint
DROP TRIGGER `files_fts_update`;--> statement-breakpoint
DROP TRIGGER `files_fts_delete`;--> statement-breakpoint
DROP TRIGGER `trigger_wake_file_added`;--> statement-breakpoint
DROP TRIGGER `trigger_wake_file_changed`;--> statement-breakpoint
DROP TRIGGER `trigger_wake_file_deleted`;--> statement-breakpoint
CREATE TABLE `billy_page_files` (
	`file_id` text PRIMARY KEY,
	`page_id` text NOT NULL,
	`version` integer NOT NULL,
	`purpose` text NOT NULL,
	`record_ids` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `billy_page_values` (
	`page_id` text NOT NULL,
	`version` integer NOT NULL,
	`source` text NOT NULL,
	`data` text NOT NULL,
	`read_at` text NOT NULL,
	`trust_level` text NOT NULL,
	`read_untrusted_file_text` integer NOT NULL,
	`record_ids` text NOT NULL,
	CONSTRAINT `billy_page_values_pk` PRIMARY KEY(`page_id`, `version`, `source`),
	CONSTRAINT "billy_page_values_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `billy_page_versions` (
	`page_id` text NOT NULL,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`locale` text NOT NULL,
	`layout` text NOT NULL,
	`sources` text NOT NULL,
	`trust_level` text NOT NULL,
	`read_untrusted_file_text` integer NOT NULL,
	`source_event_id` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT `billy_page_versions_pk` PRIMARY KEY(`page_id`, `version`),
	CONSTRAINT "billy_page_versions_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `billy_pages` (
	`page_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`version` integer NOT NULL,
	`created_at` text NOT NULL,
	`last_opened_at` text,
	`card_event_id` text,
	`forget_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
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
	CONSTRAINT "files_origin_check" CHECK("origin" IN ('owner_sent', 'forwarded', 'background_job', 'billy_page')),
	CONSTRAINT "files_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted')),
	CONSTRAINT "files_extract_state_check" CHECK("extract_state" IN ('pending', 'done', 'too_large', 'failed')),
	CONSTRAINT "files_extract_check" CHECK(("extract" IS NOT NULL) = ("extract_state" = 'done'))
);
--> statement-breakpoint
INSERT INTO `__new_files`(`file_id`, `owner_id`, `kind`, `media_type`, `byte_size`, `page_count`, `duration_seconds`, `name`, `source_event_id`, `channel`, `origin`, `trust_level`, `version`, `extract_state`, `extract`, `created_at`, `job_id`) SELECT `file_id`, `owner_id`, `kind`, `media_type`, `byte_size`, `page_count`, `duration_seconds`, `name`, `source_event_id`, `channel`, `origin`, `trust_level`, `version`, `extract_state`, `extract`, `created_at`, `job_id` FROM `files`;--> statement-breakpoint
DROP TABLE `files`;--> statement-breakpoint
ALTER TABLE `__new_files` RENAME TO `files`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `files_job` ON `files` (`job_id`);--> statement-breakpoint
CREATE INDEX `billy_page_files_page` ON `billy_page_files` (`page_id`,`version`);--> statement-breakpoint
CREATE INDEX `billy_pages_card` ON `billy_pages` (`card_event_id`);--> statement-breakpoint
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
