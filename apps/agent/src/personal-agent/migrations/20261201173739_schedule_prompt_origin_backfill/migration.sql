UPDATE `schedules` SET `prompt_origin` = 'owner_asked' WHERE `set_by` = 'owner';
--> statement-breakpoint
UPDATE `schedules` SET `prompt_origin` = 'code'
WHERE `set_by` = 'agent' AND `action` = 'run_prompt'
  AND `text` = 'Write the Brief for this morning. Cover, in this order: the Open Loops that are due today or overdue; the open Open Loops with no change for a long time; the Schedules of today; and one suggestion for what to do first. Say nothing about a part that has nothing in it. Keep the whole message short.';
--> statement-breakpoint
WITH RECURSIVE `template_parts` (`schedule_id`, `part`, `rest`) AS (
  SELECT `schedule_id`, NULL, substr(`text`, length('Check on these Open Loops and tell the Owner what is still open: ') + 1, length(`text`) - length('Check on these Open Loops and tell the Owner what is still open: ') - 1) || ', '
  FROM `schedules`
  WHERE `set_by` = 'agent' AND `action` = 'run_prompt'
    AND substr(`text`, 1, length('Check on these Open Loops and tell the Owner what is still open: ')) = 'Check on these Open Loops and tell the Owner what is still open: '
    AND `text` = 'Check on these Open Loops and tell the Owner what is still open: ' || substr(`text`, length('Check on these Open Loops and tell the Owner what is still open: ') + 1, length(`text`) - length('Check on these Open Loops and tell the Owner what is still open: ') - 1) || '.'
  UNION ALL
  SELECT `schedule_id`, substr(`rest`, 1, instr(`rest`, ', ') - 1), substr(`rest`, instr(`rest`, ', ') + 2)
  FROM `template_parts`
  WHERE `rest` <> ''
)
UPDATE `schedules` SET `prompt_origin` = 'code'
WHERE `schedule_id` IN (SELECT `schedule_id` FROM `template_parts`)
  AND `schedule_id` NOT IN (
    SELECT `template_parts`.`schedule_id` FROM `template_parts`
    WHERE `template_parts`.`part` IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM `schedule_open_loops`
        WHERE `schedule_open_loops`.`schedule_id` = `template_parts`.`schedule_id`
          AND `schedule_open_loops`.`note_id` = `template_parts`.`part`
      )
  )
  AND `schedule_id` NOT IN (
    SELECT `schedule_open_loops`.`schedule_id` FROM `schedule_open_loops`
    WHERE NOT EXISTS (
      SELECT 1 FROM `template_parts`
      WHERE `template_parts`.`schedule_id` = `schedule_open_loops`.`schedule_id`
        AND `template_parts`.`part` = `schedule_open_loops`.`note_id`
    )
  );
