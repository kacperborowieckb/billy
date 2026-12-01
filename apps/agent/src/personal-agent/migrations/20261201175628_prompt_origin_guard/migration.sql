CREATE TRIGGER `schedules_changed_code_prompt` AFTER UPDATE OF `text` ON `schedules`
WHEN OLD.`prompt_origin` = 'code' AND NEW.`prompt_origin` = 'code' AND NEW.`text` <> OLD.`text`
BEGIN
  UPDATE `schedules` SET `prompt_origin` = 'model_text' WHERE `schedule_id` = NEW.`schedule_id`;
END;
--> statement-breakpoint
UPDATE `turn_context_blocks` SET `start_trust_level` = 'untrusted'
WHERE `event_id` IN (
  SELECT `inbox_events`.`event_id` FROM `inbox_events`
  INNER JOIN `schedules` ON `schedules`.`schedule_id` = `inbox_events`.`schedule_id`
  WHERE `schedules`.`set_by` = 'agent'
);
