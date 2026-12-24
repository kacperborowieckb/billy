INSERT INTO `background_job_pictures`(`job_id`, `picture_number`, `taken_in_event_id`, `file_id`, `url`, `caption`)
SELECT `files`.`job_id`,
	row_number() OVER (PARTITION BY `files`.`job_id` ORDER BY `files`.`created_at`, `files`.`file_id`),
	substr(`files`.`source_event_id`, 1, instr(`files`.`source_event_id` || ':browser:', ':browser:') - 1),
	`files`.`file_id`,
	substr(`files`.`extract`, length(rtrim(`files`.`extract`, replace(`files`.`extract`, ' ', ''))) + 1),
	`files`.`extract`
FROM `files`
INNER JOIN `background_jobs` ON `background_jobs`.`job_id` = `files`.`job_id`
WHERE `files`.`kind` = 'photo' AND `files`.`extract` IS NOT NULL AND `background_jobs`.`status` = 'running';--> statement-breakpoint
UPDATE `background_job_messages`
SET `items` = (
	SELECT json_group_array(json(`item`)) FROM (
		SELECT json_object('text', `background_job_messages`.`text`) AS `item`
		UNION ALL
		SELECT `item` FROM (
			SELECT json_object('pictures', json_array(json_object('fileId', `file_id`, 'caption', `extract`))) AS `item`
			FROM `files`
			WHERE `files`.`job_id` = `background_job_messages`.`job_id` AND `files`.`kind` = 'photo' AND `files`.`extract` IS NOT NULL
			ORDER BY `created_at`, `file_id`
		)
	)
)
WHERE `kind` IN ('result', 'failure')
	AND EXISTS (SELECT 1 FROM `files` WHERE `files`.`job_id` = `background_job_messages`.`job_id` AND `files`.`kind` = 'photo' AND `files`.`extract` IS NOT NULL);
