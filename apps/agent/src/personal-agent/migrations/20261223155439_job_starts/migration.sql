ALTER TABLE `background_jobs` ADD `subject_id` text;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `asked_in_event_id` text;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `waits_for_place` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `background_jobs` ADD `kept_going` integer DEFAULT false NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_background_jobs` (
	`job_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`workflow_instance_id` text NOT NULL,
	`start_event_id` text NOT NULL,
	`subject_id` text,
	`asked_in_event_id` text,
	`waits_for_place` integer DEFAULT false NOT NULL,
	`goal_plan_id` text,
	`start_context` text,
	`trust_level` text NOT NULL,
	`source_connections` text NOT NULL,
	`own_accounts_read` text DEFAULT '[]' NOT NULL,
	`got_untrusted_file_text` integer NOT NULL,
	`may_hold_private_text` integer DEFAULT true NOT NULL,
	`notepad` text,
	`steps_done` integer NOT NULL,
	`work_millis` integer DEFAULT 0 NOT NULL,
	`allowance_from_cost_usd` real DEFAULT 0 NOT NULL,
	`allowance_from_job_turns` integer DEFAULT 0 NOT NULL,
	`allowance_from_work_millis` integer DEFAULT 0 NOT NULL,
	`asks_to_keep_going` integer DEFAULT false NOT NULL,
	`kept_going` integer DEFAULT false NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`instance_deleted_at` text,
	`forget_id` text,
	CONSTRAINT "background_jobs_origin_check" CHECK("origin" IN ('owner_message', 'schedule', 'trigger', 'goal_plan')),
	CONSTRAINT "background_jobs_status_check" CHECK("status" IN ('running', 'done', 'failed', 'stopped', 'forgotten')),
	CONSTRAINT "background_jobs_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_background_jobs`(`job_id`, `owner_id`, `origin`, `status`, `workflow_instance_id`, `start_event_id`, `goal_plan_id`, `start_context`, `trust_level`, `source_connections`, `own_accounts_read`, `got_untrusted_file_text`, `may_hold_private_text`, `notepad`, `steps_done`, `work_millis`, `allowance_from_cost_usd`, `allowance_from_job_turns`, `allowance_from_work_millis`, `asks_to_keep_going`, `started_at`, `ended_at`, `instance_deleted_at`, `forget_id`) SELECT `job_id`, `owner_id`, `origin`, `status`, `workflow_instance_id`, `start_event_id`, `goal_plan_id`, `start_context`, `trust_level`, `source_connections`, `own_accounts_read`, `got_untrusted_file_text`, `may_hold_private_text`, `notepad`, `steps_done`, `work_millis`, `allowance_from_cost_usd`, `allowance_from_job_turns`, `allowance_from_work_millis`, `asks_to_keep_going`, `started_at`, `ended_at`, `instance_deleted_at`, `forget_id` FROM `background_jobs`;--> statement-breakpoint
DROP TABLE `background_jobs`;--> statement-breakpoint
ALTER TABLE `__new_background_jobs` RENAME TO `background_jobs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `background_jobs_status` ON `background_jobs` (`status`);--> statement-breakpoint
CREATE INDEX `background_jobs_goal_plan` ON `background_jobs` (`goal_plan_id`);--> statement-breakpoint
CREATE INDEX `background_jobs_subject` ON `background_jobs` (`subject_id`);