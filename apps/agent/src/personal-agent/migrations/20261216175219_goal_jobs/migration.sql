ALTER TABLE `background_jobs` ADD `goal_plan_id` text;--> statement-breakpoint
ALTER TABLE `goal_plans` ADD `research_note` text;--> statement-breakpoint
ALTER TABLE `goal_plans` ADD `research_noted_at` text;--> statement-breakpoint
ALTER TABLE `goal_helps` ADD `calendar_event` text;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_background_jobs` (
	`job_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`workflow_instance_id` text NOT NULL,
	`start_event_id` text NOT NULL,
	`goal_plan_id` text,
	`start_context` text,
	`trust_level` text NOT NULL,
	`source_connections` text NOT NULL,
	`got_untrusted_file_text` integer NOT NULL,
	`notepad` text,
	`steps_done` integer NOT NULL,
	`work_millis` integer DEFAULT 0 NOT NULL,
	`allowance_from_cost_usd` real DEFAULT 0 NOT NULL,
	`allowance_from_job_turns` integer DEFAULT 0 NOT NULL,
	`allowance_from_work_millis` integer DEFAULT 0 NOT NULL,
	`asks_to_keep_going` integer DEFAULT false NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`instance_deleted_at` text,
	`forget_id` text,
	CONSTRAINT "background_jobs_origin_check" CHECK("origin" IN ('owner_message', 'goal_plan')),
	CONSTRAINT "background_jobs_status_check" CHECK("status" IN ('running', 'done', 'failed', 'stopped', 'forgotten')),
	CONSTRAINT "background_jobs_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_background_jobs`(`job_id`, `owner_id`, `origin`, `status`, `workflow_instance_id`, `start_event_id`, `start_context`, `trust_level`, `source_connections`, `got_untrusted_file_text`, `notepad`, `steps_done`, `work_millis`, `allowance_from_cost_usd`, `allowance_from_job_turns`, `allowance_from_work_millis`, `asks_to_keep_going`, `started_at`, `ended_at`, `instance_deleted_at`, `forget_id`) SELECT `job_id`, `owner_id`, `origin`, `status`, `workflow_instance_id`, `start_event_id`, `start_context`, `trust_level`, `source_connections`, `got_untrusted_file_text`, `notepad`, `steps_done`, `work_millis`, `allowance_from_cost_usd`, `allowance_from_job_turns`, `allowance_from_work_millis`, `asks_to_keep_going`, `started_at`, `ended_at`, `instance_deleted_at`, `forget_id` FROM `background_jobs`;--> statement-breakpoint
DROP TABLE `background_jobs`;--> statement-breakpoint
ALTER TABLE `__new_background_jobs` RENAME TO `background_jobs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_quiet_looks` (
	`event_id` text PRIMARY KEY,
	`started_at` text NOT NULL,
	`result` text,
	CONSTRAINT "quiet_looks_result_check" CHECK("result" IS NULL OR "result" IN ('nothing_new', 'silent', 'help', 'job_started', 'cost_budget', 'cost_limit', 'stopped', 'interrupted', 'failed'))
);
--> statement-breakpoint
INSERT INTO `__new_quiet_looks`(`event_id`, `started_at`, `result`) SELECT `event_id`, `started_at`, `result` FROM `quiet_looks`;--> statement-breakpoint
DROP TABLE `quiet_looks`;--> statement-breakpoint
ALTER TABLE `__new_quiet_looks` RENAME TO `quiet_looks`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `background_jobs_status` ON `background_jobs` (`status`);--> statement-breakpoint
CREATE INDEX `background_jobs_goal_plan` ON `background_jobs` (`goal_plan_id`);--> statement-breakpoint
CREATE INDEX `quiet_looks_started_at` ON `quiet_looks` (`started_at`);