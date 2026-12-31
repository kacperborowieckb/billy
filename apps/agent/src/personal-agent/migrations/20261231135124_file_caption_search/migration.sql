DROP TRIGGER `files_fts_insert`;--> statement-breakpoint
DROP TRIGGER `files_fts_update`;--> statement-breakpoint
DROP TRIGGER `files_fts_delete`;--> statement-breakpoint
DROP TABLE `files_fts`;--> statement-breakpoint
CREATE VIRTUAL TABLE `files_fts` USING fts5(`file_id` UNINDEXED, `name`, `extract`, `caption`);--> statement-breakpoint
INSERT INTO `files_fts` (`file_id`, `name`, `extract`, `caption`) SELECT `file_id`, `name`, coalesce(`extract`, ''), coalesce(`caption`, '') FROM `files`;--> statement-breakpoint
CREATE TRIGGER `files_fts_insert`
AFTER INSERT ON `files`
BEGIN
  INSERT INTO `files_fts` (`file_id`, `name`, `extract`, `caption`) VALUES (NEW.`file_id`, NEW.`name`, coalesce(NEW.`extract`, ''), coalesce(NEW.`caption`, ''));
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_update`
AFTER UPDATE OF `name`, `extract`, `caption` ON `files`
BEGIN
  DELETE FROM `files_fts` WHERE `file_id` = OLD.`file_id`;
  INSERT INTO `files_fts` (`file_id`, `name`, `extract`, `caption`) VALUES (NEW.`file_id`, NEW.`name`, coalesce(NEW.`extract`, ''), coalesce(NEW.`caption`, ''));
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_delete`
AFTER DELETE ON `files`
BEGIN
  DELETE FROM `files_fts` WHERE `file_id` = OLD.`file_id`;
END;
