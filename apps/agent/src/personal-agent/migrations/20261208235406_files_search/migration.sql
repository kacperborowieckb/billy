CREATE VIRTUAL TABLE `files_fts` USING fts5(`file_id` UNINDEXED, `name`, `extract`);
--> statement-breakpoint
INSERT INTO `files_fts` (`file_id`, `name`, `extract`) SELECT `file_id`, `name`, coalesce(`extract`, '') FROM `files`;
--> statement-breakpoint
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
