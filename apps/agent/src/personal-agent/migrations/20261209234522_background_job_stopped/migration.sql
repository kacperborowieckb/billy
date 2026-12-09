PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_background_jobs` (
	`job_id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`origin` text NOT NULL,
	`status` text NOT NULL,
	`workflow_instance_id` text NOT NULL,
	`start_event_id` text NOT NULL,
	`start_context` text,
	`trust_level` text NOT NULL,
	`source_connections` text NOT NULL,
	`got_untrusted_file_text` integer NOT NULL,
	`notepad` text,
	`steps_done` integer NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`instance_deleted_at` text,
	`forget_id` text,
	CONSTRAINT "background_jobs_origin_check" CHECK("origin" IN ('owner_message')),
	CONSTRAINT "background_jobs_status_check" CHECK("status" IN ('running', 'done', 'failed', 'stopped', 'forgotten')),
	CONSTRAINT "background_jobs_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
INSERT INTO `__new_background_jobs`(`job_id`, `owner_id`, `origin`, `status`, `workflow_instance_id`, `start_event_id`, `start_context`, `trust_level`, `source_connections`, `got_untrusted_file_text`, `notepad`, `steps_done`, `started_at`, `ended_at`, `instance_deleted_at`, `forget_id`) SELECT `job_id`, `owner_id`, `origin`, `status`, `workflow_instance_id`, `start_event_id`, `start_context`, `trust_level`, `source_connections`, `got_untrusted_file_text`, `notepad`, `steps_done`, `started_at`, `ended_at`, `instance_deleted_at`, `forget_id` FROM `background_jobs`;--> statement-breakpoint
DROP TABLE `background_jobs`;--> statement-breakpoint
ALTER TABLE `__new_background_jobs` RENAME TO `background_jobs`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `background_jobs_status` ON `background_jobs` (`status`);