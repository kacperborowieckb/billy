ALTER TABLE `background_jobs` ADD `found_urls` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `budget_wait_until` text;--> statement-breakpoint
UPDATE `background_jobs` SET `subject_id` = `goal_plan_id` WHERE `origin` = 'goal_plan';--> statement-breakpoint
UPDATE `background_jobs` SET
	`start_context` = json_object(
		'goal', json_extract(`start_context`, '$.goal'),
		'forwards', json('[]'),
		'fileIds', json('[]'),
		'goalWork', json_object(
			'kind', coalesce(json_extract(`start_context`, '$.goalWork.kind'), 'research'),
			'doneWhen', coalesce((SELECT `done_when` FROM `goal_plans` WHERE `goal_plans`.`goal_plan_id` = `background_jobs`.`goal_plan_id`), ''),
			'privateWords', json(coalesce(json_extract(`start_context`, '$.goalWork.privateWords'), '[]'))
		)
	),
	`notepad` = NULL,
	`may_hold_private_text` = 0,
	`knows_private_text` = 0
	WHERE `origin` = 'goal_plan' AND `status` = 'running' AND `start_context` IS NOT NULL;--> statement-breakpoint
INSERT INTO `work_log_entries` (`entry_id`, `subject_kind`, `subject_id`, `run_id`, `event_id`, `kind`, `outcome`, `trust_level`, `source_connections`, `own_accounts_read`, `got_untrusted_file_text`, `may_hold_private_text`, `knows_private_text`, `record_ids`, `recorded_at`)
	SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(6))), 'goal_plan', `goal_plan_id`, 'research-note:' || `goal_plan_id`, 'research-note:' || `goal_plan_id`, 'done', 'nothing_to_say', 'owner', '[]', '[]', 0, 0, 0, '[]', `research_noted_at`
	FROM `goal_plans` WHERE `research_note` IN ('nothing_useful') AND `research_noted_at` IS NOT NULL ORDER BY `research_noted_at`;--> statement-breakpoint
INSERT INTO `work_log_entries` (`entry_id`, `subject_kind`, `subject_id`, `run_id`, `event_id`, `kind`, `outcome`, `trust_level`, `source_connections`, `own_accounts_read`, `got_untrusted_file_text`, `may_hold_private_text`, `knows_private_text`, `record_ids`, `recorded_at`)
	SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(6))), 'goal_plan', `goal_plan_id`, 'research-note:' || `goal_plan_id`, 'research-note:' || `goal_plan_id`, 'failed', 'failed', 'owner', '[]', '[]', 0, 0, 0, '[]', `research_noted_at`
	FROM `goal_plans` WHERE `research_note` IN ('retry', 'failed') AND `research_noted_at` IS NOT NULL ORDER BY `research_noted_at`;--> statement-breakpoint
INSERT INTO `work_log_entries` (`entry_id`, `subject_kind`, `subject_id`, `run_id`, `event_id`, `kind`, `outcome`, `trust_level`, `source_connections`, `own_accounts_read`, `got_untrusted_file_text`, `may_hold_private_text`, `knows_private_text`, `record_ids`, `recorded_at`)
	SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(2)) || '-' || hex(randomblob(6))), 'goal_plan', `goal_plan_id`, 'research-note:' || `goal_plan_id`, 'research-note:' || `goal_plan_id`, 'failed', 'failed', 'owner', '[]', '[]', 0, 0, 0, '[]', `research_noted_at`
	FROM `goal_plans` WHERE `research_note` IN ('failed') AND `research_noted_at` IS NOT NULL ORDER BY `research_noted_at`;--> statement-breakpoint
UPDATE `model_usage` SET `task` = 'background_job' WHERE `task` = 'goal_job';--> statement-breakpoint
DROP INDEX IF EXISTS `background_jobs_goal_plan`;--> statement-breakpoint
ALTER TABLE `background_jobs` DROP COLUMN `goal_plan_id`;--> statement-breakpoint
ALTER TABLE `background_jobs` DROP COLUMN `kept_going`;--> statement-breakpoint
ALTER TABLE `goal_plans` DROP COLUMN `research_note`;--> statement-breakpoint
ALTER TABLE `goal_plans` DROP COLUMN `research_noted_at`;