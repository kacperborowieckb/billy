CREATE TABLE `background_job_messages` (
	`message_id` text PRIMARY KEY,
	`job_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`trust_level` text NOT NULL,
	`send_at` text NOT NULL,
	`state` text NOT NULL,
	CONSTRAINT "background_job_messages_kind_check" CHECK("kind" IN ('result', 'failure')),
	CONSTRAINT "background_job_messages_state_check" CHECK("state" IN ('waiting', 'sending')),
	CONSTRAINT "background_job_messages_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE TABLE `background_jobs` (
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
	CONSTRAINT "background_jobs_status_check" CHECK("status" IN ('running', 'done', 'failed', 'forgotten')),
	CONSTRAINT "background_jobs_trust_level_check" CHECK("trust_level" IN ('owner', 'untrusted'))
);
--> statement-breakpoint
CREATE INDEX `background_job_messages_job` ON `background_job_messages` (`job_id`);--> statement-breakpoint
CREATE INDEX `background_jobs_status` ON `background_jobs` (`status`);